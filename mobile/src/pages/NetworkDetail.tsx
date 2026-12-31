import { IconButton } from "@/components/IconButton";
import { Skeleton } from "@/design-system/components/Skeleton";
import { Link, useParams, useNavigate, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { apiClient } from "@/lib/api-client";
import { Button } from "@/design-system/components/Button";
import { ArrowLeft, Network as NetworkIcon, Box } from "lucide-react";

interface NetworkContainer {
  container_id: string;
  container_name: string;
  ipv4_address: string;
  ipv6_address: string;
  mac_address: string;
}

interface NetworkDetails {
  id: string;
  name: string;
  driver: string;
  scope: string;
  internal: boolean;
  enable_ipv6: boolean;
  labels?: Record<string, string> | null;
  host: string;
  ipam?: {
    driver: string;
    config: Array<{ subnet?: string; gateway?: string }>;
  };
  connected_containers?: NetworkContainer[];
  options?: Record<string, string>;
  created?: string;
}

interface NetworkDetailResponse {
  network: NetworkDetails;
}

const NetworkDetail = () => {
  const { id } = useParams<{ id: string }>();
  const [searchParams] = useSearchParams();
  const host = searchParams.get("host") || "";
  const navigate = useNavigate();

  const { data: network, isLoading, error, refetch } = useQuery({
    queryKey: ["network", id, host],
    queryFn: async () => {
      const res = await apiClient<NetworkDetailResponse>(
        `/api/v1/networks/${id}?host=${encodeURIComponent(host)}`
      );
      return res.network;
    },
    enabled: !!id && !!host,
  });

  return (
    <div className="py-4 px-4 max-w-2xl mx-auto break-words">
      <div className="flex items-center gap-3 mb-4">
        <IconButton aria-label="Go back" onClick={() => window.history.state?.idx ? navigate(-1) : navigate("/networks", { replace: true })}>
          <ArrowLeft className="h-4 w-4" />
        </IconButton>
        <div className="flex-1 min-w-0">
          <h1 className="text-lg font-bold truncate">{network?.name || id?.slice(0, 12)}</h1>
          {network && <p className="text-xs text-content-subtle font-mono truncate">{network.driver} / {network.scope}</p>}
        </div>
      </div>

      {!host && (
        <p role="alert">Missing host. <Link className="underline" to="/networks">Choose a network from the list</Link>.</p>
      )}

      {isLoading && (
        <div role="region" aria-busy="true" aria-label="Loading network details" className="space-y-4">
          <span className="sr-only">Loading network details…</span>
          <Skeleton className="h-48 w-full rounded-xl" />
          <Skeleton className="h-32 w-full rounded-xl" />
        </div>
      )}

      {error && (
        <div role="alert" className="break-words rounded-xl bg-feedback-danger-foreground/10 px-4 py-4 text-sm text-feedback-danger-foreground mb-4">
          <p className="font-medium">Failed to load network details</p>
          <p className="text-xs mt-1">
            {error instanceof Error ? error.message : "Unknown error"}
          </p>
          <Button appearance="secondary" className="mt-2" onClick={() => void refetch()}>Retry</Button>
        </div>
      )}

      {network && (
        <div className="space-y-4">
          {/* Info */}
          <div className="glass-panel rounded-xl p-4">
            <h2 className="text-sm font-semibold mb-3">Details</h2>
            <div className="space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-content-subtle">ID</span>
                <span className="font-mono">{network.id.slice(0, 12)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-content-subtle">Driver</span>
                <span>{network.driver}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-content-subtle">Scope</span>
                <span>{network.scope}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-content-subtle">Internal</span>
                <span>{network.internal ? "Yes" : "No"}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-content-subtle">IPv6</span>
                <span>{network.enable_ipv6 ? "Enabled" : "Disabled"}</span>
              </div>
              {network.host && (
                <div className="flex justify-between">
                  <span className="text-content-subtle">Host</span>
                  <span>{network.host}</span>
                </div>
              )}
            </div>
          </div>

          {/* IPAM */}
          {network.ipam && (
            <div className="glass-panel rounded-xl p-4">
              <h2 className="text-sm font-semibold mb-3">IPAM Configuration</h2>
              <div className="space-y-2 text-xs">
                <div className="flex justify-between">
                  <span className="text-content-subtle">Driver</span>
                  <span>{network.ipam.driver}</span>
                </div>
                {network.ipam.config?.map((cfg, i) => (
                  <div key={i} className="space-y-1">
                    {cfg.subnet && (
                      <div className="flex justify-between">
                        <span className="text-content-subtle">Subnet</span>
                        <span className="font-mono">{cfg.subnet}</span>
                      </div>
                    )}
                    {cfg.gateway && (
                      <div className="flex justify-between">
                        <span className="text-content-subtle">Gateway</span>
                        <span className="font-mono">{cfg.gateway}</span>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Connected Containers */}
          {network.connected_containers && network.connected_containers.length > 0 && (
            <div className="glass-panel rounded-xl p-4">
              <h2 className="text-sm font-semibold mb-3">
                Connected Containers ({network.connected_containers.length})
              </h2>
              <div className="space-y-2">
                {network.connected_containers.map((c) => (
                  <Link
                    key={c.container_id}
                    className="flex items-center gap-3 p-2 rounded-lg bg-surface-background-subtle/50 cursor-pointer"
                    to={`/container/${encodeURIComponent(c.container_id)}?host=${encodeURIComponent(host)}`}
                  >
                    <Box className="h-4 w-4 text-content-subtle shrink-0" />
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-medium truncate">{c.container_name}</p>
                      {c.ipv4_address && (
                        <p className="text-xs text-content-subtle font-mono">{c.ipv4_address}</p>
                      )}
                    </div>
                  </Link>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default NetworkDetail;
