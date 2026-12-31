import { ResourceListStatus } from "@/components/ResourceListStatus";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { apiClient } from "@/lib/api-client";
import { Button } from "@/design-system/components/Button";
import { Network as NetworkIcon, ChevronRight } from "lucide-react";

interface DockerNetwork {
  id: string;
  name: string;
  driver: string;
  scope: string;
  internal: boolean;
  enable_ipv6: boolean;
  labels?: Record<string, string> | null;
  host: string;
  containers: number;
}

interface HostError {
  host: string;
  error?: string;
  message?: string;
}

interface NetworksResponse {
  networks: DockerNetwork[];
  hosts: string[];
  hostErrors?: HostError[];
}

const Networks = () => {
  const { data, isLoading, error, refetch, isRefetching } = useQuery({
    queryKey: ["networks"],
    queryFn: async () => {
      return apiClient<NetworksResponse>("/api/v1/networks");
    },
  });

  const networks = data?.networks || [];
  const hostErrors = data?.hostErrors;

  return (
    <div className="mx-auto max-w-2xl p-4 break-words">
      <h1 className="text-xl font-bold mb-4">Networks</h1>

      {hostErrors && hostErrors.length > 0 && (
        <div className="mb-4 rounded-xl bg-feedback-warning-foreground/10 px-3 py-2 text-xs text-feedback-warning-foreground">
          <p className="font-medium mb-1">Some hosts could not be reached:</p>
          {hostErrors.map((he) => (
            <p key={he.host}>{he.host}: {he.message || he.error || "Host unavailable"}</p>
          ))}
          <Button className="mt-2" appearance="secondary" disabled={isRefetching} onClick={() => refetch()}>Retry hosts</Button>
        </div>
      )}

      <ResourceListStatus resource="networks" loading={isLoading} error={error} retry={() => refetch()} retrying={isRefetching} stale={!!data} />

      <div className="space-y-3">
        {networks.length === 0 && !isLoading && !error && !hostErrors?.length && (
          <p className="text-center text-content-subtle text-sm py-10">No networks found. Networks appear here when hosts create them.</p>
        )}
        {networks.map((net) => (
          <Link
            key={`${net.host}:${net.id}`}
            className="glass-panel block rounded-xl p-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-focus-outer-border"
            to={`/network/${encodeURIComponent(net.id)}?host=${encodeURIComponent(net.host)}`}
          >
            <div className="flex items-start gap-3">
              <div className="w-8 h-8 rounded-lg bg-surface-background-subtle flex items-center justify-center shrink-0">
                <NetworkIcon className="h-4 w-4 text-content-subtle" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="font-semibold text-sm">{net.name}</p>
                <div className="flex flex-wrap gap-2 mt-1">
                  <span className="text-xs px-2 py-0.5 rounded-full bg-surface-background-subtle text-content-primary">{net.driver}</span>
                  <span className="text-xs px-2 py-0.5 rounded-full bg-surface-background-subtle text-content-primary">{net.scope}</span>
                  {net.internal && <span className="text-xs px-2 py-0.5 rounded-full bg-feedback-warning-foreground/20 text-feedback-warning-foreground">internal</span>}
                  {net.enable_ipv6 && <span className="text-xs px-2 py-0.5 rounded-full bg-feedback-info-foreground/20 text-feedback-info-foreground">IPv6</span>}
                </div>
                <div className="flex flex-wrap items-center gap-3 mt-1">
                  {net.containers > 0 && (
                    <span className="text-xs text-content-subtle">{net.containers} container{net.containers !== 1 ? "s" : ""}</span>
                  )}
                  {net.host && <span className="text-xs text-content-subtle">{net.host}</span>}
                </div>
              </div>
              <ChevronRight className="h-4 w-4 text-content-subtle shrink-0 mt-1" />
            </div>
          </Link>
        ))}
      </div>
    </div>
  );
};

export default Networks;
