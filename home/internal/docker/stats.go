package docker

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"sync"
	"time"

	"github.com/docker/docker/api/types/container"
	"github.com/docker/docker/client"
	"github.com/hhftechnology/vps-monitor/internal/models"
)

const statsCacheTTL = 3 * time.Second

// statsCache holds cached container stats with TTL
type statsCache struct {
	sync.RWMutex
	entries map[string]*cacheEntry
}

type cacheEntry struct {
	stats     *models.ContainerStats
	timestamp time.Time
}

var cache = &statsCache{
	entries: make(map[string]*cacheEntry),
}

func getCachedStats(key string) *models.ContainerStats {
	cache.RLock()
	defer cache.RUnlock()

	if entry, ok := cache.entries[key]; ok && time.Since(entry.timestamp) < statsCacheTTL {
		return entry.stats
	}
	return nil
}

func setCachedStats(key string, stats *models.ContainerStats) {
	cache.Lock()
	defer cache.Unlock()

	cache.entries[key] = &cacheEntry{
		stats:     stats,
		timestamp: time.Now(),
	}

	if len(cache.entries) > 100 {
		pruneCache()
	}
}

func pruneCache() {
	for key, entry := range cache.entries {
		if time.Since(entry.timestamp) > 10*time.Second {
			delete(cache.entries, key)
		}
	}
}

// cpuSample is one raw CPU counter reading, kept per container so
// consecutive polls can be diffed. Podman's one-shot stats endpoint leaves
// PreCPUStats zeroed (Docker double-samples server-side), which would turn
// the naive calculation into a since-start average instead of current usage.
type cpuSample struct {
	totalUsage  uint64
	systemUsage uint64
	readAt      time.Time
}

const cpuSampleMaxAge = 2 * time.Minute

var (
	prevCPUMu      sync.Mutex
	prevCPUSamples = map[string]cpuSample{}
)

// swapPrevCPUSample stores the current reading and returns the previous one.
func swapPrevCPUSample(key string, current cpuSample) (cpuSample, bool) {
	prevCPUMu.Lock()
	defer prevCPUMu.Unlock()

	prev, ok := prevCPUSamples[key]
	prevCPUSamples[key] = current

	if len(prevCPUSamples) > 256 {
		for k, s := range prevCPUSamples {
			if time.Since(s.readAt) > cpuSampleMaxAge {
				delete(prevCPUSamples, k)
			}
		}
	}
	return prev, ok
}

// currentCPUPercent returns an instantaneous CPU percentage. When the engine
// pre-populated PreCPUStats (Docker), its window is used directly; otherwise
// (Podman one-shot) the reading is diffed against our previous poll. The very
// first Podman reading falls back to the engine numbers — a since-start
// average — which is better than reporting 0.
func currentCPUPercent(key string, stats *container.StatsResponse) float64 {
	current := cpuSample{
		totalUsage:  stats.CPUStats.CPUUsage.TotalUsage,
		systemUsage: stats.CPUStats.SystemUsage,
		readAt:      time.Now(),
	}
	prev, ok := swapPrevCPUSample(key, current)

	if stats.PreCPUStats.SystemUsage > 0 {
		return calculateCPUPercent(stats)
	}

	if ok && time.Since(prev.readAt) < cpuSampleMaxAge &&
		current.totalUsage >= prev.totalUsage &&
		current.systemUsage > prev.systemUsage {
		cpuDelta := float64(current.totalUsage - prev.totalUsage)
		systemDelta := float64(current.systemUsage - prev.systemUsage)
		return (cpuDelta / systemDelta) * numCPUs(stats) * 100.0
	}

	return calculateCPUPercent(stats)
}

type ContainerIdentifier struct {
	ID   string
	Host string
}

func (c *MultiHostClient) GetContainerStats(ctx context.Context, hostName, containerID string) (*models.ContainerStats, error) {
	cacheKey := fmt.Sprintf("%s:%s", hostName, containerID)

	if stats := getCachedStats(cacheKey); stats != nil {
		return stats, nil
	}

	apiClient, err := c.GetClient(hostName)
	if err != nil {
		return nil, err
	}

	statsResp, err := apiClient.ContainerStats(ctx, containerID, false)
	if err != nil {
		return nil, err
	}
	defer statsResp.Body.Close()

	var v container.StatsResponse
	if err := json.NewDecoder(statsResp.Body).Decode(&v); err != nil {
		return nil, err
	}

	stats := containerSample(&v, cacheKey, hostName, containerID)
	setCachedStats(cacheKey, &stats)
	return &stats, nil
}

func containerSample(v *container.StatsResponse, key, host, id string) models.ContainerStats {
	percent, used, limit := calculateMemoryStats(v)
	sample := models.ContainerStats{
		ID: id, ContainerID: id, Host: host, CPUPercent: currentCPUPercent(key, v),
		MemoryPercent: percent, MemoryUsed: used, MemoryUsage: used, MemoryLimit: limit,
		PIDs: v.PidsStats.Current, Timestamp: v.Read.Unix(),
	}
	if v.Read.IsZero() {
		sample.Timestamp = time.Now().Unix()
	}
	for _, n := range v.Networks {
		sample.NetworkRx += n.RxBytes
		sample.NetworkTx += n.TxBytes
	}
	for _, io := range v.BlkioStats.IoServiceBytesRecursive {
		switch io.Op {
		case "Read", "read":
			sample.BlockRead += io.Value
		case "Write", "write":
			sample.BlockWrite += io.Value
		}
	}
	return sample
}

func (c *MultiHostClient) GetContainerStatsOnce(ctx context.Context, host, id string) (*models.ContainerStats, error) {
	cl, err := c.GetClient(host)
	if err != nil {
		return nil, err
	}
	res, err := cl.ContainerStatsOneShot(ctx, id)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	var v container.StatsResponse
	if err := json.NewDecoder(res.Body).Decode(&v); err != nil {
		return nil, err
	}
	sample := containerSample(&v, host+":"+id, host, id)
	return &sample, nil
}

func (c *MultiHostClient) GetAllContainersStats(ctx context.Context, host string) ([]models.ContainerStats, error) {
	cl, err := c.GetClient(host)
	if err != nil {
		return nil, err
	}
	return c.runningStats(ctx, host, cl)
}

func (c *MultiHostClient) runningStats(ctx context.Context, name string, cl *client.Client) ([]models.ContainerStats, error) {
	containers, err := cl.ContainerList(ctx, container.ListOptions{})
	if err != nil {
		return nil, err
	}
	ids := make([]ContainerIdentifier, 0, len(containers))
	for _, ctr := range containers {
		ids = append(ids, ContainerIdentifier{ID: ctr.ID, Host: name})
	}
	return c.GetBulkContainerStats(ctx, ids), nil
}

func (c *MultiHostClient) StreamContainerStats(ctx context.Context, host, id string) (<-chan models.ContainerStats, <-chan error) {
	samples := make(chan models.ContainerStats)
	errs := make(chan error, 1)
	go func() {
		defer close(samples)
		defer close(errs)
		cl, err := c.GetClient(host)
		if err != nil {
			errs <- err
			return
		}
		response, err := cl.ContainerStats(ctx, id, true)
		if err != nil {
			errs <- err
			return
		}
		defer response.Body.Close()
		dec := json.NewDecoder(response.Body)
		for {
			var v container.StatsResponse
			if err := dec.Decode(&v); err != nil {
				if err != io.EOF && ctx.Err() == nil {
					errs <- err
				}
				return
			}
			select {
			case samples <- containerSample(&v, host+":"+id, host, id):
			case <-ctx.Done():
				return
			}
		}
	}()
	return samples, errs
}

func (c *MultiHostClient) GetBulkContainerStats(ctx context.Context, containers []ContainerIdentifier) []models.ContainerStats {
	var results []models.ContainerStats
	var mu sync.Mutex
	var wg sync.WaitGroup

	for _, cont := range containers {
		wg.Add(1)
		go func(identifier ContainerIdentifier) {
			defer wg.Done()

			if ctx.Err() != nil {
				return
			}

			stats, err := c.GetContainerStats(ctx, identifier.Host, identifier.ID)
			if err != nil {
				return
			}

			mu.Lock()
			results = append(results, *stats)
			mu.Unlock()
		}(cont)
	}

	wg.Wait()
	return results
}

func (c *MultiHostClient) GetAllRunningContainerStats(ctx context.Context) ([]models.ContainerStats, error) {
	// An unreachable host must not fail the whole call, so host errors are
	// dropped.
	byHost, _ := eachHost(ctx, c, c.runningStats)
	var results []models.ContainerStats
	for _, stats := range byHost {
		results = append(results, stats...)
	}
	return results, nil
}

// RunningContainers lists the running containers of every host include
// accepts; the hosts it rejects are not contacted and come back empty. A host
// whose listing failed is absent from the result.
func (c *MultiHostClient) RunningContainers(ctx context.Context, include func(host string) bool) map[string][]models.ContainerInfo {
	byHost, _ := eachHost(ctx, c, func(ctx context.Context, name string, cl *client.Client) ([]models.ContainerInfo, error) {
		if !include(name) {
			return nil, nil
		}
		containers, err := cl.ContainerList(ctx, container.ListOptions{All: false})
		if err != nil {
			return nil, err
		}
		labelPodStacks(ctx, cl, containers)
		infos := make([]models.ContainerInfo, 0, len(containers))
		for _, ctr := range containers {
			infos = append(infos, models.ContainerInfo{ID: ctr.ID, Names: ctr.Names, Labels: ctr.Labels, Host: name})
		}
		return infos, nil
	})
	return byHost
}

func calculateCPUPercent(stats *container.StatsResponse) float64 {
	if stats.CPUStats.CPUUsage.TotalUsage < stats.PreCPUStats.CPUUsage.TotalUsage || stats.CPUStats.SystemUsage < stats.PreCPUStats.SystemUsage {
		return 0
	}
	cpuDelta := float64(stats.CPUStats.CPUUsage.TotalUsage - stats.PreCPUStats.CPUUsage.TotalUsage)
	systemDelta := float64(stats.CPUStats.SystemUsage - stats.PreCPUStats.SystemUsage)

	if systemDelta <= 0 || cpuDelta <= 0 {
		return 0.0
	}

	return (cpuDelta / systemDelta) * numCPUs(stats) * 100.0
}

func numCPUs(stats *container.StatsResponse) float64 {
	n := float64(stats.CPUStats.OnlineCPUs)
	if n == 0 {
		if n = float64(len(stats.CPUStats.CPUUsage.PercpuUsage)); n == 0 {
			n = 1
		}
	}
	return n
}

func calculateMemoryStats(stats *container.StatsResponse) (percent float64, usage uint64, limit uint64) {
	usage = stats.MemoryStats.Usage
	limit = stats.MemoryStats.Limit

	// Subtract reclaimable page cache so the figure matches `docker stats`.
	// cgroup v1 reports it as total_inactive_file, cgroup v2 (the modern
	// default) as inactive_file; using only the old "cache" key over-reported
	// memory on v2 hosts, where that key is absent.
	if v, ok := stats.MemoryStats.Stats["total_inactive_file"]; ok && v < usage {
		usage -= v
	} else if v, ok := stats.MemoryStats.Stats["inactive_file"]; ok && v < usage {
		usage -= v
	}

	if limit > 0 {
		percent = (float64(usage) / float64(limit)) * 100.0
	}

	return
}
