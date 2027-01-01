import { ResourceListStatus } from "@/components/ResourceListStatus";
import { useMemo, useState } from "react";
import { Activity, Play, Square, Search, Loader2 } from "lucide-react";

import { Input } from "@/design-system/components/Input";
import { Button } from "@/design-system/components/Button";
import { ProgressBar } from "@/design-system/components/ProgressBar";
import { useContainers } from "@/hooks/use-containers";
import { useContainerStatsStream } from "@/hooks/use-container-stats-stream";
import { formatPercent } from "@/lib/number-format";

function formatBytes(bytes: number) {
  if (!bytes) return "0 B";
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function StatsCard({
  containerId,
  host,
  name,
  image,
  enabled,
  onToggle,
}: {
  containerId: string;
  host: string;
  name: string;
  image: string;
  enabled: boolean;
  onToggle: () => void;
}) {
  const { stats, error, isConnected } = useContainerStatsStream({
    containerId,
    host,
    enabled,
  });

  return (
    <div className="glass-panel rounded-xl p-4 space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-semibold truncate">{name}</p>
          <p className="text-sm text-content-subtle font-mono truncate">{image}</p>
          <p className="text-sm text-content-subtle mt-1">{host}</p>
        </div>
        <Button size="default" appearance={enabled ? "secondary" : "primary"} onClick={onToggle} className="gap-1.5 shrink-0">
          {enabled ? <Square className="h-3 w-3" /> : <Play className="h-3 w-3" />}
          {enabled ? "Stop" : "Start"}
        </Button>
      </div>

      {error && (
        <div className="rounded-lg bg-feedback-danger-foreground/10 px-3 py-2 text-xs text-feedback-danger-foreground">
          {error}
        </div>
      )}

      {!enabled && !stats && (
        <div className="rounded-lg bg-surface-background-subtle/60 px-3 py-3 text-xs text-content-subtle">
          Tap Start to stream live stats.
        </div>
      )}

      {enabled && !stats && !error && (
        <div className="flex items-center gap-2 rounded-lg bg-surface-background-subtle/60 px-3 py-3 text-xs text-content-subtle">
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          Connecting...
        </div>
      )}

      {stats && (
        <>
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="text-content-subtle">CPU</span>
              <span className="font-medium">{formatPercent(stats.cpu_percent, 1)}</span>
            </div>
            <ProgressBar aria-label="Progress" valueLabel={false} value={Math.min(stats.cpu_percent, 100)} className="h-2" />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="text-content-subtle">Memory</span>
              <span className="font-medium">{formatPercent(stats.memory_percent, 1)}</span>
            </div>
            <ProgressBar aria-label="Progress" valueLabel={false} value={Math.min(stats.memory_percent, 100)} className="h-2" />
            <p className="text-sm text-content-subtle">
              {formatBytes(stats.memory_usage)} / {formatBytes(stats.memory_limit)}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-2 text-xs">
            <div className="rounded-lg bg-surface-background-subtle/50 px-3 py-2">
              <p className="text-content-subtle">Network</p>
              <p className="font-medium mt-1">{formatBytes(stats.network_rx)} / {formatBytes(stats.network_tx)}</p>
            </div>
            <div className="rounded-lg bg-surface-background-subtle/50 px-3 py-2">
              <p className="text-content-subtle">PIDs</p>
              <p className="font-medium mt-1">{stats.pids}</p>
            </div>
          </div>

          <p className="text-sm text-content-subtle">
            {isConnected ? "Streaming live" : "Stream disconnected"}
          </p>
        </>
      )}
    </div>
  );
}

const Stats = () => {
  const { data, isLoading, error, isRefetching, refetch } = useContainers();
  const [search, setSearch] = useState("");
  const [enabledContainers, setEnabledContainers] = useState<Set<string>>(new Set());

  const runningContainers = useMemo(() => {
    return (data?.containers || []).filter((container) => container.state === "running");
  }, [data?.containers]);

  const filteredContainers = useMemo(() => {
    if (!search) return runningContainers;
    const value = search.toLowerCase();
    return runningContainers.filter((container) =>
      container.name.toLowerCase().includes(value)
      || container.image.toLowerCase().includes(value)
      || container.id.toLowerCase().startsWith(value),
    );
  }, [runningContainers, search]);

  const handleToggle = (containerId: string) => {
    setEnabledContainers((prev) => {
      const next = new Set(prev);
      if (next.has(containerId)) {
        next.delete(containerId);
      } else {
        next.add(containerId);
      }
      return next;
    });
  };

  const allEnabled = filteredContainers.length > 0 && filteredContainers.every((container) => enabledContainers.has(container.id));

  return (
    <div className="pt-4 px-4 max-w-2xl mx-auto">
      <div className="flex items-center justify-between gap-3 mb-4">
        <div>
          <h1 className="text-xl font-bold">Stats</h1>
          <p className="text-xs text-content-subtle mt-1">Live monitoring for running containers</p>
        </div>
        <span className="rounded-full bg-surface-background-subtle px-2 py-1 text-sm text-content-subtle">
          {enabledContainers.size} streaming
        </span>
      </div>

      <div className="relative mb-3">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-content-subtle" />
        <Input
          aria-label="Search running containers"
          placeholder="Search running containers..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="pl-9 h-10"
        />
      </div>

      <div className="flex gap-2 mb-4">
        <Button
          size="default"
          appearance={allEnabled ? "secondary" : "primary"}
          onClick={() => {
            if (allEnabled) {
              setEnabledContainers(new Set());
              return;
            }
            setEnabledContainers(new Set(filteredContainers.map((container) => container.id)));
          }}
          disabled={filteredContainers.length === 0}
        >
          {allEnabled ? "Stop all" : "Start all"}
        </Button>
        <span className="rounded-full bg-surface-background-subtle px-2 py-1 text-sm text-content-subtle self-center">
          {data && !error ? filteredContainers.length : "—"} running
        </span>
      </div>

      <ResourceListStatus resource="containers" loading={isLoading} error={error} retry={() => refetch()} retrying={isRefetching} stale={!!data} />

      {!isLoading && !error && filteredContainers.length === 0 && (
        <div className="rounded-xl bg-surface-background-subtle/60 px-4 py-8 text-center text-sm text-content-subtle">
          <Activity className="h-8 w-8 mx-auto mb-3 opacity-70" />
          {runningContainers.length === 0
            ? "No running containers found."
            : "No running containers match your search."}
          {search && <Button appearance="secondary" className="mt-3 block mx-auto" onClick={() => setSearch("")}>Clear search</Button>}
        </div>
      )}

      <div className="space-y-3">
        {filteredContainers.map((container) => (
          <StatsCard
            key={container.id}
            containerId={container.id}
            host={container.host || ""}
            name={container.name}
            image={container.image}
            enabled={enabledContainers.has(container.id)}
            onToggle={() => handleToggle(container.id)}
          />
        ))}
      </div>
    </div>
  );
};

export default Stats;
