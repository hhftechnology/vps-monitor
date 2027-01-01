import { useQuery } from "@tanstack/react-query";
import { apiClient } from "@/lib/api-client";

interface BackendSystemStats {
  hostInfo: {
    hostname: string;
    platform: string;
    platformVersion: string;
    kernelVersion: string;
    arch: string;
    uptime: number;
    cpuLogical: number;
    cpuPhysical?: number;
  };
  usage: {
    cpuPercent: number;
    memoryPercent: number;
    memoryTotal: number;
    memoryUsed: number;
    diskPercent: number;
    diskTotal: number;
    diskUsed: number;
  };
}

export interface SystemStatsData {
  hostname: string;
  cpuLogical: number;
  cpuPhysical?: number;
  cpuPercent: number;
  memoryPercent: number;
  memoryUsed: number;
  memoryTotal: number;
  diskPercent: number;
  diskUsed: number;
  diskTotal: number;
}

export function useSystemStats() {
  return useQuery({
    queryKey: ["system-stats"],
    queryFn: async () => {
      const data = await apiClient<BackendSystemStats>("/api/v1/system/stats");
      return {
        hostname: data.hostInfo?.hostname || "",
        cpuLogical: data.hostInfo?.cpuLogical || 0,
        cpuPhysical: data.hostInfo?.cpuPhysical,
        cpuPercent: data.usage?.cpuPercent || 0,
        memoryPercent: data.usage?.memoryPercent || 0,
        memoryUsed: data.usage?.memoryUsed || 0,
        memoryTotal: data.usage?.memoryTotal || 0,
        diskPercent: data.usage?.diskPercent || 0,
        diskUsed: data.usage?.diskUsed || 0,
        diskTotal: data.usage?.diskTotal || 0,
      } as SystemStatsData;
    },
    refetchInterval: 5000,
  });
}
