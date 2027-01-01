package alerts

import (
	"context"
	"fmt"
	"github.com/hhftechnology/vps-monitor/internal/push"
	"log"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"
	"github.com/hhftechnology/vps-monitor/internal/config"
	"github.com/hhftechnology/vps-monitor/internal/docker"
	"github.com/hhftechnology/vps-monitor/internal/models"
	"github.com/hhftechnology/vps-monitor/internal/stats"
)

// Monitor handles background monitoring and alerting
type Monitor struct {
	Mobile   *push.Service
	docker   *docker.MultiHostClient
	dockerMu sync.RWMutex
	config   *config.AlertConfig
	history  *AlertHistory
	stats    *stats.HistoryManager
	store    statsStore
	stopCh   chan struct{}
	wg       sync.WaitGroup

	// Track container states for detecting changes
	containerStates map[string]string // key: host:containerID, value: state
	statesMu        sync.RWMutex
	statsRetention  time.Duration
	lastPrune       time.Time
}

type statsStore interface {
	InsertContainerStat(stat models.ContainerStats) error
	PruneContainerStatsOlderThan(cutoff time.Time) error
}

// NewMonitor creates a new alert monitor
func NewMonitor(dockerClient *docker.MultiHostClient, alertConfig *config.AlertConfig, store statsStore, statsRetention time.Duration) *Monitor {
	return &Monitor{
		docker:          dockerClient,
		config:          alertConfig,
		history:         NewAlertHistory(100), // Keep last 100 alerts
		stats:           stats.NewHistoryManager(),
		store:           store,
		stopCh:          make(chan struct{}),
		containerStates: make(map[string]string),
		statsRetention:  statsRetention,
	}
}

func (m *Monitor) UpdateDockerClient(client *docker.MultiHostClient) {
	m.dockerMu.Lock()
	m.docker = client
	m.dockerMu.Unlock()
}

func (m *Monitor) getDockerClient() *docker.MultiHostClient {
	m.dockerMu.RLock()
	defer m.dockerMu.RUnlock()
	return m.docker
}

// Start begins the background monitoring
func (m *Monitor) Start() {
	log.Printf("Starting alert monitor (interval: %s, CPU threshold: %.1f%%, Memory threshold: %.1f%%)",
		m.config.CheckInterval, m.config.CPUThreshold, m.config.MemoryThreshold)

	m.wg.Add(1)
	go m.monitorLoop()
}

// Stop gracefully stops the monitor
func (m *Monitor) Stop() {
	close(m.stopCh)
	m.wg.Wait()
	log.Println("Alert monitor stopped")
}

// GetHistory returns the alert history
func (m *Monitor) GetHistory() *AlertHistory {
	return m.history
}

func (m *Monitor) GetStatsHistory() *stats.HistoryManager {
	return m.stats
}

// monitorLoop is the main monitoring loop
func (m *Monitor) monitorLoop() {
	defer m.wg.Done()

	// Initial check
	m.checkAll()

	ticker := time.NewTicker(m.config.CheckInterval)
	defer ticker.Stop()

	for {
		select {
		case <-ticker.C:
			m.checkAll()
		case <-m.stopCh:
			return
		}
	}
}

// checkAll performs all monitoring checks
func (m *Monitor) checkAll() {
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()

	m.checkContainerStates(ctx)
	m.checkResourceThresholds(ctx)
}

// checkContainerStates checks for container state changes
func (m *Monitor) checkContainerStates(ctx context.Context) {
	dockerClient := m.getDockerClient()
	if dockerClient == nil {
		return
	}

	containersMap, _, err := dockerClient.ListContainersAllHosts(ctx)
	if err != nil {
		log.Printf("Alert monitor: failed to list containers: %v", err)
		return
	}

	m.statesMu.Lock()
	defer m.statesMu.Unlock()

	// Track current containers
	currentContainers := make(map[string]struct{})

	for hostName, containers := range containersMap {
		for _, ctr := range containers {
			key := fmt.Sprintf("%s:%s", hostName, ctr.ID)
			currentContainers[key] = struct{}{}

			containerName := ctr.ID[:12]
			if len(ctr.Names) > 0 {
				containerName = strings.TrimPrefix(ctr.Names[0], "/")
			}

			// Check if state changed
			if prevState, exists := m.containerStates[key]; exists {
				if prevState != ctr.State {
					// State changed
					if ctr.State == "exited" || ctr.State == "dead" {
						m.triggerAlert(models.ThresholdAlert{
							ID:            uuid.New().String(),
							Type:          models.AlertContainerStopped,
							ContainerID:   ctr.ID,
							ContainerName: containerName,
							Host:          hostName,
							Message:       fmt.Sprintf("Container %s stopped (was: %s, now: %s)", containerName, prevState, ctr.State),
							Timestamp:     time.Now().Unix(),
						})
					} else if ctr.State == "running" && (prevState == "exited" || prevState == "dead" || prevState == "created") {
						m.triggerAlert(models.ThresholdAlert{
							ID:            uuid.New().String(),
							Type:          models.AlertContainerStarted,
							ContainerID:   ctr.ID,
							ContainerName: containerName,
							Host:          hostName,
							Message:       fmt.Sprintf("Container %s started", containerName),
							Timestamp:     time.Now().Unix(),
						})
					}
				}
			}

			m.containerStates[key] = ctr.State
		}
	}

	// Clean up containers that no longer exist
	for key := range m.containerStates {
		if _, exists := currentContainers[key]; !exists {
			delete(m.containerStates, key)
			parts := strings.SplitN(key, ":", 2)
			if len(parts) == 2 {
				m.stats.CleanupContainer(parts[0], parts[1])
			}
		}
	}
}

// checkResourceThresholds checks CPU and memory thresholds
func (m *Monitor) checkResourceThresholds(ctx context.Context) {
	dockerClient := m.getDockerClient()
	if dockerClient == nil {
		return
	}

	containersMap, _, err := dockerClient.ListContainersAllHosts(ctx)
	if err != nil {
		return
	}

	for hostName, containers := range containersMap {
		for _, ctr := range containers {
			if ctr.State != "running" {
				continue
			}

			stats, err := dockerClient.GetContainerStatsOnce(ctx, hostName, ctr.ID)
			if err != nil {
				continue
			}
			m.stats.RecordStats(hostName, ctr.ID, *stats)
			if m.store != nil {
				if err := m.store.InsertContainerStat(*stats); err != nil {
					log.Printf("Alert monitor: failed to persist stats for %s on %s: %v", ctr.ID, hostName, err)
				}
			}

			containerName := ctr.ID[:12]
			if len(ctr.Names) > 0 {
				containerName = strings.TrimPrefix(ctr.Names[0], "/")
			}

			// Check CPU threshold
			if stats.CPUPercent > m.config.CPUThreshold {
				m.triggerAlert(models.ThresholdAlert{
					ID:            uuid.New().String(),
					Type:          models.AlertCPUThreshold,
					ContainerID:   ctr.ID,
					ContainerName: containerName,
					Host:          hostName,
					Message:       fmt.Sprintf("Container %s CPU usage (%.1f%%) exceeds threshold (%.1f%%)", containerName, stats.CPUPercent, m.config.CPUThreshold),
					Value:         stats.CPUPercent,
					Threshold:     m.config.CPUThreshold,
					Timestamp:     time.Now().Unix(),
				})
			}

			// Check memory threshold
			if stats.MemoryPercent > m.config.MemoryThreshold {
				m.triggerAlert(models.ThresholdAlert{
					ID:            uuid.New().String(),
					Type:          models.AlertMemoryThreshold,
					ContainerID:   ctr.ID,
					ContainerName: containerName,
					Host:          hostName,
					Message:       fmt.Sprintf("Container %s memory usage (%.1f%%) exceeds threshold (%.1f%%)", containerName, stats.MemoryPercent, m.config.MemoryThreshold),
					Value:         stats.MemoryPercent,
					Threshold:     m.config.MemoryThreshold,
					Timestamp:     time.Now().Unix(),
				})
			}
		}
	}

	if m.store != nil && m.statsRetention > 0 && (m.lastPrune.IsZero() || time.Since(m.lastPrune) >= time.Hour) {
		if err := m.store.PruneContainerStatsOlderThan(time.Now().Add(-m.statsRetention)); err != nil {
			log.Printf("Alert monitor: failed to prune persisted stats: %v", err)
		} else {
			m.lastPrune = time.Now()
		}
	}
}

// triggerAlert handles a new alert
func (m *Monitor) triggerAlert(alert models.ThresholdAlert) {
	if !m.config.Enabled {
		return
	}

	log.Printf("Alert: %s - %s", alert.Type, alert.Message)

	// Add to history
	m.history.Add(alert)
	if m.config.AlertsFilter != "critical" || isCriticalAlert(alert) {
		m.Mobile.Notify(push.Event{Body: "A container alert needs attention.", Route: "/alerts"})
	}

	// Send webhook
	if m.config.WebhookURL != "" {
		if m.config.AlertsFilter == "critical" && !isCriticalAlert(alert) {
			return
		}

		go func() {
			ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
			defer cancel()

			if err := SendWebhook(ctx, m.config.WebhookURL, alert); err != nil {
				log.Printf("Failed to send webhook for alert %s: %v", alert.ID, err)
			}
		}()
	}
}

func isCriticalAlert(alert models.ThresholdAlert) bool {
	return alert.Type == models.AlertCPUThreshold || alert.Type == models.AlertMemoryThreshold
}
