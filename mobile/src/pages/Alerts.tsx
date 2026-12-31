import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { AlertManagement } from "@/components/AlertManagement";
import { useContainers } from "@/hooks/use-containers";
import { apiClient } from "@/lib/api-client";
import { useState } from "react";
import { Loader2, AlertTriangle, Check, RefreshCcw } from "lucide-react";
import { Button } from "@/design-system/components/Button";
import { toast } from "@/lib/notifications";

interface Alert {
  id: string;
  type: string;
  container_id: string;
  container_name: string;
  host: string;
  message: string;
  value?: number;
  threshold?: number;
  timestamp: number;
  acknowledged: boolean;
}

interface AlertsResponse {
  alerts: Alert[];
  unacknowledgedCount: number;
}

interface AlertConfig {
  enabled: boolean;
  cpu_threshold?: number;
  memory_threshold?: number;
  check_interval?: string;
  webhook_enabled?: boolean;
}

interface AlertConfigResponse {
  config: AlertConfig;
}

function formatTimestamp(ts: number): string {
  if (!ts) return "";
  return new Date(ts * 1000).toLocaleString();
}

const Alerts = () => {
  const [showAcknowledged, setShowAcknowledged] = useState(false);
  const qc = useQueryClient();
  const readOnly = useContainers().data?.readOnly ?? true;

  const { data, isLoading, isRefetching, refetch, error } = useQuery({
    queryKey: ["alerts"],
    queryFn: async () => {
      const res = await apiClient<AlertsResponse>("/api/v1/alerts");
      return res;
    },
    refetchInterval: 10000,
  });

  const { data: config } = useQuery({
    queryKey: ["alerts-config"],
    queryFn: async () => {
      const res = await apiClient<AlertConfigResponse>("/api/v1/alerts/config");
      return res.config;
    },
  });

  const alerts = data?.alerts || [];
  const filteredAlerts = showAcknowledged
    ? alerts
    : alerts.filter((alert) => !alert.acknowledged);

  const { mutate: ack } = useMutation({
    mutationFn: (id: string) => apiClient(`/api/v1/alerts/${id}/acknowledge`, { method: "POST" }),
    onSuccess: () => {
      toast.success("Alert acknowledged");
      qc.invalidateQueries({ queryKey: ["alerts"] });
    },
    onError: (err) => {
      toast.error("Failed to acknowledge alert", {
        description: err instanceof Error ? err.message : "Unknown error",
      });
    },
  });

  const { mutate: ackAll, isPending: isAckAllPending } = useMutation({
    mutationFn: () => apiClient("/api/v1/alerts/acknowledge-all", { method: "POST" }),
    onSuccess: () => {
      toast.success("All alerts acknowledged");
      qc.invalidateQueries({ queryKey: ["alerts"] });
    },
    onError: (err) => {
      toast.error("Failed to acknowledge all alerts", {
        description: err instanceof Error ? err.message : "Unknown error",
      });
    },
  });

  return (
    <div className="pt-4 px-4 max-w-2xl mx-auto">
      <div className="flex items-center justify-between mb-4">
        <h1 className="text-xl font-bold">Alerts</h1>
        <div className="flex items-center gap-2">
          <Button
            appearance="ghost"
            size="large"
            className="h-8 w-8"
            onClick={() => refetch()}
            disabled={isRefetching}
          >
            <RefreshCcw className={`h-3.5 w-3.5 ${isRefetching ? "animate-spin" : ""}`} />
          </Button>
          {(data?.unacknowledgedCount ?? 0) > 0 && (
            <span className="text-xs bg-feedback-danger-foreground/15 text-feedback-danger-foreground px-2 py-1 rounded-full font-medium">
              {data?.unacknowledgedCount} unacknowledged
            </span>
          )}
        </div>
      </div>

      <AlertManagement readOnly={readOnly} />
      {config && (
        <div className="glass-panel rounded-xl p-4 mb-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-sm font-semibold">Alert configuration</p>
              <p className="text-xs text-content-subtle mt-1">
                {config.enabled ? "Monitoring enabled" : "Monitoring disabled"}
              </p>
            </div>
            <span className={`rounded-full px-2 py-1 text-[10px] font-medium ${
              config.enabled
                ? "bg-feedback-success-foreground/15 text-feedback-success-foreground"
                : "bg-surface-background-subtle text-content-subtle"
            }`}>
              {config.enabled ? "Enabled" : "Disabled"}
            </span>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2 text-xs text-content-subtle">
            <div>CPU threshold: <span className="text-content-primary">{config.cpu_threshold ?? "—"}%</span></div>
            <div>Memory threshold: <span className="text-content-primary">{config.memory_threshold ?? "—"}%</span></div>
            <div>Check interval: <span className="text-content-primary">{config.check_interval || "—"}</span></div>
            <div>Webhook: <span className="text-content-primary">{config.webhook_enabled ? "Configured" : "Off"}</span></div>
          </div>
        </div>
      )}

      <div className="flex items-center gap-2 mb-4">
        <Button appearance={showAcknowledged ? "primary" : "secondary"} size="default" onClick={() => setShowAcknowledged(!showAcknowledged)}>
          {showAcknowledged ? "Hide acknowledged" : "Show acknowledged"}
        </Button>
        {(data?.unacknowledgedCount ?? 0) > 0 && (
          <Button size="default" onClick={() => ackAll()} disabled={readOnly || isAckAllPending}>
            {isAckAllPending ? "Acknowledging..." : "Acknowledge all"}
          </Button>
        )}
      </div>

      {isLoading && (
        <div className="flex items-center justify-center py-20">
          <Loader2 className="h-6 w-6 animate-spin text-action-primary-background" />
        </div>
      )}

      {error && (
        <div className="rounded-xl bg-feedback-danger-foreground/10 px-4 py-4 text-sm text-feedback-danger-foreground mb-4">
          <p className="font-medium">Failed to load alerts</p>
          <p className="text-xs mt-1">
            {error instanceof Error ? error.message : "Unknown error"}
          </p>
        </div>
      )}

      <div className="space-y-3">
        {filteredAlerts.length === 0 && !isLoading && (
          <p className="text-center text-content-subtle text-sm py-10">No alerts</p>
        )}
        {filteredAlerts.map((alert) => (
          <div
            key={alert.id}
            className={`glass-panel rounded-xl p-4 animate-fade-in ${
              alert.acknowledged ? "opacity-60" : ""
            }`}
          >
            <div className="flex items-start gap-3">
              <div className="w-8 h-8 rounded-lg bg-feedback-danger-foreground/15 flex items-center justify-center shrink-0">
                <AlertTriangle className="h-4 w-4 text-feedback-danger-foreground" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="font-semibold text-sm">{alert.type.replace(/_/g, " ")}</p>
                <p className="text-xs text-content-subtle mt-0.5">{alert.message}</p>
                {alert.container_name && (
                  <p className="text-[10px] text-content-subtle mt-0.5">{alert.container_name}</p>
                )}
                <div className="flex items-center gap-2 mt-1">
                  {alert.timestamp && (
                    <span className="text-[10px] text-content-subtle">{formatTimestamp(alert.timestamp)}</span>
                  )}
                  {alert.host && (
                    <span className="text-[10px] text-content-subtle">{alert.host}</span>
                  )}
                </div>
              </div>
              {!alert.acknowledged && (
                <Button appearance="ghost" size="large" className="h-7 w-7 shrink-0" disabled={readOnly} onClick={() => ack(alert.id)}>
                  <Check className="h-3.5 w-3.5 text-feedback-success-foreground" />
                </Button>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

export default Alerts;
