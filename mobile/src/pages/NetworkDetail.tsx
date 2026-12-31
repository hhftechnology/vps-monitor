import { useParams, useNavigate, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { apiClient } from "@/lib/api-client";
import { Button } from "@/design-system/components/Button";
import { ArrowLeft, Loader2, Network as NetworkIcon, Box } from "lucide-react";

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

  const { data: network, isLoading, error } = useQuery({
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
    <div className="pt-4 px-4 max-w-2xl mx-auto">
      <div className="flex items-center gap-3 mb-4">
        <Button appearance="ghost" size="large" className="h-8 w-8" onClick={() => navigate(-1)}>
          <ArrowLeft className="h-4 w-4" />
        </Button>
        <div className="flex-1 min-w-0">
          <h1 className="text-lg font-bold truncate">{network?.name || id?.slice(0, 12)}</h1>
          <p className="text-xs text-content-subtle font-mono truncate">{network?.driver} / {network?.scope}</p>
        </div>
      </div>

      {isLoading && (
        <div className="flex items-center justify-center py-20">
          <Loader2 className="h-6 w-6 animate-spin text-action-primary-background" />
        </div>
      )}

      {error && (
        <div className="rounded-xl bg-feedback-danger-foreground/10 px-4 py-4 text-sm text-feedback-danger-foreground mb-4">
          <p className="font-medium">Failed to load network details</p>
          <p className="text-xs mt-1">
            {error instanceof Error ? error.message : "Unknown error"}
          </p>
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
                  <div
                    key={c.container_id}
                    className="flex items-center gap-3 p-2 rounded-lg bg-surface-background-subtle/50 cursor-pointer"
                    onClick={() => navigate(`/container/${c.container_id}?host=${encodeURIComponent(host)}`)}
                  >
                    <Box className="h-4 w-4 text-content-subtle shrink-0" />
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-medium truncate">{c.container_name}</p>
                      {c.ipv4_address && (
                        <p className="text-[10px] text-content-subtle font-mono">{c.ipv4_address}</p>
                      )}
                    </div>
                  </div>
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
