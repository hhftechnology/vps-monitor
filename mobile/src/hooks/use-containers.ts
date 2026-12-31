import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiClient } from "@/lib/api-client";
import { normalizeHostNames } from "@/lib/hosts";
import type { ContainerInfo } from "@/components/ContainerCard";

interface ApiContainer {
  id: string;
  names: string[];
  image: string;
  image_id: string;
  command: string;
  created: number;
  state: string;
  status: string;
  labels?: Record<string, string>;
  host: string;
  historical_stats?: {
    cpu_1h: number;
    memory_1h: number;
    cpu_12h: number;
    memory_12h: number;
  };
}

interface HostError {
  host: string;
  error?: string;
  message?: string;
}

interface ContainersResponse {
  containers: ApiContainer[];
  hosts: string[];
  readOnly: boolean;
  hostErrors?: HostError[];
  coolifyConfigured?: boolean;
}

export interface ContainersQueryData {
  containers: ContainerInfo[];
  hosts: string[];
  readOnly: boolean;
  hostErrors?: HostError[];
  coolifyConfigured?: boolean;
}

function mapContainer(c: ApiContainer): ContainerInfo {
  const name = c.names?.[0]?.replace(/^\//, "") || c.id.slice(0, 12);
  return {
    id: c.id,
    name,
    image: c.image,
    state: (c.state as ContainerInfo["state"]) || "exited",
    status: c.status,
    host: c.host,
    labels: c.labels,
    historicalStats: c.historical_stats,
  };
}

export function useContainers() {
  return useQuery<ContainersQueryData>({
    queryKey: ["containers"],
    queryFn: async () => {
      const data = await apiClient<ContainersResponse>("/api/v1/containers");
      return {
        containers: (data.containers || []).map(mapContainer),
        hosts: normalizeHostNames(data.hosts || []),
        readOnly: data.readOnly ?? false,
        hostErrors: data.hostErrors,
        coolifyConfigured: data.coolifyConfigured,
      };
    },
    refetchInterval: 5000,
  });
}

export function useContainerAction() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      id,
      action,
      host,
    }: {
      id: string;
      action: "start" | "stop" | "restart" | "remove";
      host: string;
    }) => {
      const endpoint =
        action === "remove"
          ? `/api/v1/containers/${id}/remove?host=${encodeURIComponent(host)}`
          : `/api/v1/containers/${id}/${action}?host=${encodeURIComponent(host)}`;
      return apiClient<{ message?: string; status?: string }>(endpoint, { method: "POST" });
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["containers"] }),
  });
}
