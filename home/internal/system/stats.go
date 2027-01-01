package system

import (
	"context"
	"github.com/shirou/gopsutil/v4/disk"
	"os"
	"runtime"
	"sync"

	"github.com/shirou/gopsutil/v4/cpu"
	"github.com/shirou/gopsutil/v4/host"
	"github.com/shirou/gopsutil/v4/mem"
)

type SystemStats struct {
	HostInfo HostInfo `json:"hostInfo"`
	Usage    Usage    `json:"usage"`
}

type HostInfo struct {
	Hostname        string `json:"hostname"`
	Platform        string `json:"platform"`
	PlatformVersion string `json:"platformVersion"`
	KernelVersion   string `json:"kernelVersion"`
	Arch            string `json:"arch"`
	Uptime          uint64 `json:"uptime"`
	CPULogical      int    `json:"cpuLogical"`
	CPUPhysical     int    `json:"cpuPhysical,omitempty"`
}

type Usage struct {
	CPUPercent    float64 `json:"cpuPercent"`
	MemoryPercent float64 `json:"memoryPercent"`
	MemoryTotal   uint64  `json:"memoryTotal"`
	MemoryUsed    uint64  `json:"memoryUsed"`
	DiskPercent   float64 `json:"diskPercent"`
	DiskTotal     uint64  `json:"diskTotal"`
	DiskUsed      uint64  `json:"diskUsed"`
}

var cpuCounts = sync.OnceValues(func() (int, int) {
	logical, err := cpu.Counts(true)
	if err != nil || logical < 1 {
		logical = runtime.NumCPU()
	}
	physical, _ := cpu.Counts(false)
	return logical, physical
})

// Init points gopsutil at /host/proc when it is mounted, so a containerized
// server reports host metrics instead of its own namespace's.
func Init() {
	if _, err := os.Stat("/host/proc"); err == nil {
		os.Setenv("HOST_PROC", "/host/proc")
	}
}

// InContainer reports whether the server runs inside a Docker or Podman
// container, where the OS hostname is the container's and not the machine's.
func InContainer() bool {
	for _, marker := range []string{"/.dockerenv", "/run/.containerenv"} {
		if _, err := os.Stat(marker); err == nil {
			return true
		}
	}
	return false
}

func GetStats(ctx context.Context) (*SystemStats, error) {
	hInfo, err := host.InfoWithContext(ctx)
	if err != nil {
		return nil, err
	}

	vMem, err := mem.VirtualMemoryWithContext(ctx)
	if err != nil {
		return nil, err
	}

	// A zero interval returns usage since the previous call without blocking
	// the request; the very first call may report 0.
	cpuPercents, err := cpu.PercentWithContext(ctx, 0, false)
	if err != nil {
		return nil, err
	}

	var cpuPercent float64
	if len(cpuPercents) > 0 {
		cpuPercent = cpuPercents[0]
	}

	cpuLog, cpuPhys := cpuCounts()
	// Get Disk Usage for root partition
	// If running in container with /host mounted, use /host, otherwise use /
	diskPath := "/"
	if _, err := os.Stat("/host"); err == nil {
		diskPath = "/host"
	}

	var diskPercent float64
	var diskTotal, diskUsed uint64
	diskUsage, err := disk.UsageWithContext(ctx, diskPath)
	if err == nil {
		diskPercent = diskUsage.UsedPercent
		diskTotal = diskUsage.Total
		diskUsed = diskUsage.Used
	}

	return &SystemStats{
		HostInfo: HostInfo{
			Hostname:        hInfo.Hostname,
			Platform:        hInfo.Platform,
			PlatformVersion: hInfo.PlatformVersion,
			KernelVersion:   hInfo.KernelVersion,
			Arch:            runtime.GOARCH,
			Uptime:          hInfo.Uptime,
			CPULogical:      cpuLog,
			CPUPhysical:     cpuPhys,
		},
		Usage: Usage{
			CPUPercent:    cpuPercent,
			MemoryPercent: vMem.UsedPercent,
			MemoryTotal:   vMem.Total,
			MemoryUsed:    vMem.Used,
			DiskPercent:   diskPercent,
			DiskTotal:     diskTotal,
			DiskUsed:      diskUsed,
		},
	}, nil
}
