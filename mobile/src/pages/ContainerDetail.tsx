import { IconButton } from "@/components/IconButton";
import { Skeleton } from "@/design-system/components/Skeleton";
import { Checkbox } from "@/design-system/components/Checkbox";
import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { useParams, useNavigate, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { apiClient, buildApiUrl, buildAuthHeaders, buildWsUrl } from "@/lib/api-client";
import { useContainers } from "@/hooks/use-containers";
import { useContainerStatsStream } from "@/hooks/use-container-stats-stream";
import { Button } from "@/design-system/components/Button";
import { Tabs } from "@/design-system/components/Tabs";
import {
  ArrowLeft,
  Play,
  Square,
  RotateCw,
  Download,
  Pause,
  PlayCircle,
  Search,
  X,
  Loader2,
  AlertCircle,
  TerminalSquare,
} from "lucide-react";
import ContainerResources from "@/components/ContainerResources";
import EnvironmentVarsTab from "@/components/EnvironmentVarsTab";
import { Input } from "@/design-system/components/Input";
import { cn } from "@/lib/utils";
import { formatCompactNumber, formatPercent } from "@/lib/number-format";
import { toast } from "@/lib/notifications";
import {
  LineChart, Line, XAxis, YAxis, ResponsiveContainer, Tooltip as ReTooltip,
} from "recharts";

interface ContainerDetailResponse {
  container: {
    Name: string;
    Config?: { Image: string; Labels?: Record<string, string> };
    State?: { Status: string };
  };
}

interface StatsPoint {
  time: string;
  cpu: number;
  memory: number;
  netRx: number;
  netTx: number;
}

function formatNetworkBytes(bytes: number) {
  if (!bytes) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${formatCompactNumber(bytes / 1024, 1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${formatCompactNumber(bytes / (1024 * 1024), 1)} MB`;
  return `${formatCompactNumber(bytes / (1024 * 1024 * 1024), 2)} GB`;
}

const ContainerDetail = () => {
  const { id } = useParams<{ id: string }>();
  const [searchParams] = useSearchParams();
  const host = searchParams.get("host") || "";
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { data: containersData, error: accessError, refetch: retryAccess } = useContainers();
  const [activeTab, setActiveTab] = useState("logs");
  const [actionLoading, setActionLoading] = useState<string | null>(null);

  const readOnly = !!accessError || containersData?.readOnly !== false;

  const { data: container, isLoading, error, refetch } = useQuery({
    queryKey: ["container", id, host],
    queryFn: async () => {
      const data = await apiClient<ContainerDetailResponse>(
        `/api/v1/containers/${id}?host=${encodeURIComponent(host)}`,
      );
      const { Name, Config, State } = data.container;
      return { name: Name, image: Config?.Image, labels: Config?.Labels, state: State?.Status };
    },
    enabled: !!id && !!host,
  });

  const { data: historyStats } = useQuery({
    queryKey: ["container-history", id, host],
    queryFn: () =>
      apiClient<{
        cpu_1h: number;
        memory_1h: number;
        cpu_12h: number;
        memory_12h: number;
        has_data: boolean;
      }>(`/api/v1/containers/${id}/stats/history?host=${encodeURIComponent(host)}`),
    enabled: Boolean(id && host),
    staleTime: 60_000,
    refetchInterval: 60_000,
  });

  const isRunning = container?.state === "running";

  const handleAction = async (action: "start" | "stop" | "restart") => {
    if (!id || !host || readOnly || !container || error || actionLoading) return;

    setActionLoading(action);
    try {
      const result = await apiClient<{ message?: string; status?: string }>(
        `/api/v1/containers/${id}/${action}?host=${encodeURIComponent(host)}`,
        { method: "POST" },
      );
      toast[result?.status === "pending" ? "info" : "success"](
        result?.message || (result?.status === "pending" ? "Container action queued" : `Container ${action === "stop" ? "stopped" : action + "ed"}`),
      );
      queryClient.invalidateQueries({ queryKey: ["container", id, host] });
      queryClient.invalidateQueries({ queryKey: ["containers"] });
    } catch (err) {
      toast.error(`Failed to ${action} container`, {
        description: err instanceof Error ? err.message : "Unknown error",
      });
    } finally {
      setActionLoading(null);
    }
  };

  const isCoolifyManaged = container?.labels?.["coolify.managed"] === "true";
  const containerName = container?.name?.replace(/^\//, "") || id?.slice(0, 12);

  return (
    <div className="py-4 px-4 max-w-2xl mx-auto">
      <div className="flex flex-wrap items-center gap-3 mb-4">
        <IconButton aria-label="Go back" onClick={() => window.history.state?.idx ? navigate(-1) : navigate("/", { replace: true })}>
          <ArrowLeft className="h-4 w-4" />
        </IconButton>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <h1 className="text-lg font-bold truncate">{containerName}</h1>
            {isCoolifyManaged && (
              <span className="text-xs px-1.5 py-0.5 rounded-full bg-feedback-info-foreground/20 text-feedback-info-foreground font-medium shrink-0">Coolify</span>
            )}
          </div>
          <p className="text-xs text-content-subtle font-mono truncate">{container?.image}</p>
        </div>
        {!readOnly && container && !error && (
          <div className="flex w-full justify-end gap-2 sm:w-auto">
            {container?.state !== "running" && (
              <IconButton
                aria-label={`Start ${containerName} on ${host}`}
                disabled={!!actionLoading}
                onClick={() => handleAction("start")}
              >
                {actionLoading === "start" ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Play className="h-4 w-4 text-feedback-success-foreground" />
                )}
              </IconButton>
            )}
            {container?.state === "running" && (
              <IconButton
                aria-label={`Stop ${containerName} on ${host}`}
                disabled={!!actionLoading}
                onClick={() => handleAction("stop")}
              >
                {actionLoading === "stop" ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Square className="h-4 w-4 text-feedback-danger-foreground" />
                )}
              </IconButton>
            )}
            <IconButton
              aria-label={`Restart ${containerName} on ${host}`}
              disabled={!!actionLoading}
              onClick={() => handleAction("restart")}
            >
              {actionLoading === "restart" ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <RotateCw className="h-4 w-4" />
              )}
            </IconButton>
          </div>
        )}
      </div>

      {accessError && (
        <div role="alert" className="mb-4 space-y-2 text-sm">
          <p>Could not verify permissions. Container actions are disabled.</p>
          <Button appearance="secondary" onClick={() => void retryAccess()}>Retry permissions</Button>
        </div>
      )}

      {containersData?.readOnly && !accessError && (
        <div className="mb-4 rounded-xl bg-feedback-warning-foreground/10 px-3 py-2 text-xs text-feedback-warning-foreground">
          Server is in read-only mode. Start/stop/restart, terminal access, and env edits are disabled.
        </div>
      )}

      {!host && (
        <div className="mb-4 rounded-xl bg-feedback-danger-foreground/10 px-4 py-4 text-sm text-feedback-danger-foreground">
          Missing host. Choose a container from the dashboard.
        </div>
      )}

      {isLoading && (
        <div role="region" aria-busy="true" aria-label="Loading container details" className="space-y-4">
          <span className="sr-only">Loading container details…</span>
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-56 w-full rounded-xl" />
        </div>
      )}

      {error && (
        <div role="alert" className="mb-4 break-words rounded-xl bg-feedback-danger-foreground/10 px-4 py-4 text-sm text-feedback-danger-foreground">
          <p className="font-medium">Failed to load container details</p>
          <p className="text-xs mt-1">
            {error instanceof Error ? error.message : "Unknown error"}
          </p>
          <Button appearance="secondary" className="mt-2" onClick={() => void refetch()}>Retry</Button>
        </div>
      )}

      {!isLoading && !error && host && (
        <Tabs value={activeTab} onValueChange={setActiveTab}>
        <Tabs.List className="w-full flex overflow-x-auto mb-4">
          <Tabs.Tab value="logs">Logs</Tabs.Tab>
          <Tabs.Tab value="stats">Stats</Tabs.Tab>
          <Tabs.Tab value="terminal">Terminal</Tabs.Tab>
          <Tabs.Tab value="env">Env</Tabs.Tab>
          <Tabs.Tab value="resources">Resources</Tabs.Tab>
        </Tabs.List>

        <Tabs.Panel value="logs">
          <LogViewer containerId={id!} host={host} />
        </Tabs.Panel>

        <Tabs.Panel value="stats">
          <StatsViewer
            containerId={id!}
            host={host}
            isRunning={!!isRunning}
            historyStats={historyStats}
          />
        </Tabs.Panel>

        <Tabs.Panel value="terminal">
          <TerminalViewer containerId={id!} host={host} isRunning={!!isRunning} disabled={readOnly} />
        </Tabs.Panel>

        <Tabs.Panel value="env">
          <EnvironmentVarsTab key={JSON.stringify([host,id])} containerId={id!} host={host} readOnly={readOnly} />
        </Tabs.Panel>
        <Tabs.Panel value="resources">
          <ContainerResources id={id!} host={host} readOnly={readOnly} />
        </Tabs.Panel>
        </Tabs>
      )}
    </div>
  );
};

function LogViewer({ containerId, host }: { containerId: string; host: string }) {
  const [logs, setLogs] = useState<string[]>([]);
  const [streaming, setStreaming] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [showSearch, setShowSearch] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [autoScroll, setAutoScroll] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!streaming) {
      abortRef.current?.abort();
      return;
    }

    setError(null);
    const controller = new AbortController();
    abortRef.current = controller;

    const fetchLogs = async () => {
      try {
        const res = await fetch(
          buildApiUrl(`/api/v1/containers/${containerId}/logs/parsed`, {
            follow: true,
            host,
            tail: 200,
          }),
          {
            headers: buildAuthHeaders(),
            signal: controller.signal,
          },
        );

        if (!res.ok) {
          setError(`Failed to fetch logs: ${res.statusText}`);
          return;
        }

        const reader = res.body?.getReader();
        if (!reader) {
          setError("Streaming not supported");
          return;
        }

        const decoder = new TextDecoder();
        let buffer = "";

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;

          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() || "";

          const newLogs: string[] = [];
          for (const line of lines) {
            if (!line.trim()) continue;
            try {
              const entry = JSON.parse(line) as { timestamp?: number | string; message?: string; raw?: string };
              const display = entry.timestamp
                ? `${new Date(entry.timestamp).toLocaleTimeString()} ${entry.message}`
                : entry.message || entry.raw || line;
              newLogs.push(display);
            } catch {
              newLogs.push(line);
            }
          }

          if (newLogs.length > 0) {
            setLogs((prev) => [...prev.slice(-2000), ...newLogs]);
          }
        }
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") return;
        setError(err instanceof Error ? err.message : "Connection lost");
      }
    };

    fetchLogs();

    return () => controller.abort();
  }, [containerId, host, streaming]);

  useEffect(() => {
    if (autoScroll && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [logs, autoScroll]);

  const handleDownload = async () => {
    const text = logs.join("\n");
    if (!text) return;

    if (navigator.share) {
      try {
        await navigator.share({
          title: `${containerId.slice(0, 12)} logs`,
          text,
        });
        return;
      } catch {
        // Fall back to browser download below.
      }
    }

    const blob = new Blob([text], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${containerId.slice(0, 12)}-logs.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const filteredLogs = searchQuery
    ? logs.filter((l) => l.toLowerCase().includes(searchQuery.toLowerCase()))
    : logs;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          appearance={streaming ? "primary" : "secondary"}
          size="default"
          onClick={() => setStreaming(!streaming)}
          className="gap-1.5"
        >
          {streaming ? <Pause className="h-3 w-3" /> : <PlayCircle className="h-3 w-3" />}
          {streaming ? "Pause" : "Resume"}
        </Button>
        <IconButton aria-label="Search logs" aria-expanded={showSearch} onClick={() => setShowSearch(!showSearch)}>
          <Search className="h-3.5 w-3.5" />
        </IconButton>
        <IconButton aria-label="Download logs" disabled={!logs.length} onClick={() => void handleDownload()}>
          <Download className="h-3.5 w-3.5" />
        </IconButton>
        <label className="flex items-center gap-1.5 ml-auto text-xs text-content-subtle cursor-pointer">
          <Checkbox aria-label="Auto-scroll" checked={autoScroll} onCheckedChange={setAutoScroll} />
          Auto-scroll
        </label>
      </div>

      {showSearch && (
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-content-subtle" />
          <Input
            aria-label="Log search"
            placeholder="Search logs..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            size="large"
            className="pl-7 pr-10"
          />
          {searchQuery && (
            <IconButton aria-label="Clear log search"
              onClick={() => setSearchQuery("")}
              className="absolute right-0 top-1/2 -translate-y-1/2 text-content-subtle"
            >
              <X className="size-4" />
            </IconButton>
          )}
        </div>
      )}

      {error && (
        <div role="alert" className="flex items-center gap-2 text-sm text-feedback-danger-foreground bg-feedback-danger-foreground/10 rounded-lg px-3 py-2">
          <AlertCircle className="h-4 w-4 shrink-0" />
          {error}
        </div>
      )}

      <div
        ref={scrollRef}
        className="glass-panel rounded-xl p-3 h-[50vh] overflow-y-auto font-mono text-xs leading-relaxed"
        onScroll={() => {
          if (!scrollRef.current) return;
          const { scrollTop, scrollHeight, clientHeight } = scrollRef.current;
          setAutoScroll(scrollHeight - scrollTop - clientHeight < 50);
        }}
      >
        {filteredLogs.length === 0 ? (
          <p className="text-content-subtle text-center py-10">
            {error ? "Stream unavailable" : searchQuery ? "No matching log lines" : streaming ? "Waiting for logs..." : "No logs"}
          </p>
        ) : (
          filteredLogs.map((line, i) => {
            const isError = /error|fatal|panic/i.test(line);
            const isWarn = /warn/i.test(line);
            return (
              <div
                key={i}
                className={cn(
                  "py-0.5 border-b border-surface-border/30 break-all",
                  isError && "text-feedback-danger-foreground",
                  isWarn && "text-feedback-warning-foreground",
                )}
              >
                {searchQuery ? highlightText(line, searchQuery) : line}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

function highlightText(text: string, query: string) {
  if (!query) return text;
  const parts = text.split(new RegExp(`(${query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})`, "gi"));
  return (
    <>
      {parts.map((part, i) =>
        part.toLowerCase() === query.toLowerCase() ? (
          <mark key={i} className="bg-feedback-warning-foreground/30 text-content-primary rounded px-0.5">{part}</mark>
        ) : (
          part
        ),
      )}
    </>
  );
}

function StatsViewer({
  containerId,
  host,
  isRunning,
  historyStats,
}: {
  containerId: string;
  host: string;
  isRunning: boolean;
  historyStats?: {
    cpu_1h: number;
    memory_1h: number;
    cpu_12h: number;
    memory_12h: number;
  };
}) {
  const { history, stats, error, isConnected } = useContainerStatsStream({
    containerId,
    host,
    enabled: isRunning,
  });

  const chartData = useMemo<StatsPoint[]>(() => {
    return history.map((point) => ({
      time: new Date(point.receivedAt).toLocaleTimeString(),
      cpu: point.cpu_percent || 0,
      memory: point.memory_usage ? point.memory_usage / (1024 * 1024) : 0,
      netRx: point.network_rx || 0,
      netTx: point.network_tx || 0,
    }));
  }, [history]);

  if (!isRunning) {
    return (
      <div className="rounded-xl bg-surface-background-subtle/60 px-4 py-6 text-center text-sm text-content-subtle">
        Start the container to view live stats.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {historyStats && (
        <div className="grid grid-cols-2 gap-3">
          <div className="glass-panel rounded-xl p-3 text-center">
            <p className="text-sm text-content-subtle mb-1">1h CPU / RAM</p>
            <p className="text-sm font-semibold">
              {historyStats.cpu_1h.toFixed(1)}% / {historyStats.memory_1h.toFixed(1)}%
            </p>
          </div>
          <div className="glass-panel rounded-xl p-3 text-center">
            <p className="text-sm text-content-subtle mb-1">12h CPU / RAM</p>
            <p className="text-sm font-semibold">
              {historyStats.cpu_12h.toFixed(1)}% / {historyStats.memory_12h.toFixed(1)}%
            </p>
          </div>
        </div>
      )}
      {error && (
        <div className="flex items-center gap-2 text-sm text-feedback-danger-foreground bg-feedback-danger-foreground/10 rounded-lg px-3 py-2">
          <AlertCircle className="h-4 w-4 shrink-0" />
          {error}
        </div>
      )}

      {!isConnected && !stats && !error && (
        <div className="rounded-xl bg-surface-background-subtle/60 px-4 py-3 text-sm text-content-subtle">
          Connecting to stats stream...
        </div>
      )}

      <div className="grid grid-cols-2 gap-3">
        <div className="glass-panel rounded-xl p-3 text-center">
          <p className="text-sm text-content-subtle mb-1">CPU</p>
          <p className="text-2xl font-bold text-action-primary-background">{formatPercent(stats?.cpu_percent, 1)}</p>
        </div>
        <div className="glass-panel rounded-xl p-3 text-center">
          <p className="text-sm text-content-subtle mb-1">Memory</p>
          <p className="text-2xl font-bold text-feedback-info-foreground">
            {`${formatCompactNumber((stats?.memory_usage || 0) / (1024 * 1024), 1)} MB`}
          </p>
        </div>
      </div>

      <div className="glass-panel rounded-xl p-3">
        <p className="text-xs font-medium mb-2">CPU Usage</p>
        <ResponsiveContainer width="100%" height={150}>
          <LineChart data={chartData}>
            <XAxis dataKey="time" tick={false} stroke="var(--surface-border)" />
            <YAxis domain={[0, 100]} tick={{ fill: "var(--content-primary)", fontSize: 10 }} stroke="var(--surface-border)" width={30} />
            <ReTooltip
              wrapperClassName="chart-tooltip"
              formatter={(value: number) => [`${formatCompactNumber(value, 2)}%`, "CPU"]}
            />
            <Line isAnimationActive={false} type="monotone" dataKey="cpu" stroke="var(--action-primary-background)" strokeWidth={2} dot={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>

      <div className="glass-panel rounded-xl p-3">
        <p className="text-xs font-medium mb-2">Memory Usage (MB)</p>
        <ResponsiveContainer width="100%" height={150}>
          <LineChart data={chartData}>
            <XAxis dataKey="time" tick={false} stroke="var(--surface-border)" />
            <YAxis tick={{ fill: "var(--content-primary)", fontSize: 10 }} stroke="var(--surface-border)" width={40} />
            <ReTooltip
              wrapperClassName="chart-tooltip"
              formatter={(value: number) => [`${formatCompactNumber(value, 2)} MB`, "Memory"]}
            />
            <Line isAnimationActive={false} type="monotone" dataKey="memory" stroke="var(--feedback-info-foreground)" strokeWidth={2} dot={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>

      <div className="glass-panel rounded-xl p-3">
        <p className="text-xs font-medium mb-2">Network I/O</p>
        <ResponsiveContainer width="100%" height={150}>
          <LineChart data={chartData}>
            <XAxis dataKey="time" tick={false} stroke="var(--surface-border)" />
            <YAxis tick={{ fill: "var(--content-primary)", fontSize: 10 }} stroke="var(--surface-border)" width={40} />
            <ReTooltip
              wrapperClassName="chart-tooltip"
              formatter={(value: number, name: string) => [formatNetworkBytes(value), name === "netRx" ? "RX" : "TX"]}
            />
            <Line isAnimationActive={false} type="monotone" dataKey="netRx" stroke="var(--feedback-success-foreground)" strokeWidth={2} dot={false} name="RX" />
            <Line isAnimationActive={false} type="monotone" dataKey="netTx" stroke="var(--feedback-warning-foreground)" strokeWidth={2} dot={false} name="TX" />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

function TerminalViewer({
  containerId,
  host,
  isRunning,
  disabled,
}: {
  containerId: string;
  host: string;
  isRunning: boolean;
  disabled: boolean;
}) {
  const termRef = useRef<HTMLDivElement>(null);
  const [termError, setTermError] = useState<string | null>(null);
  const [disconnected, setDisconnected] = useState(false);
  const [reconnectKey, setReconnectKey] = useState(0);

  const initTerminal = useCallback(async () => {
    if (!termRef.current || disabled || !isRunning) return;

    setDisconnected(false);

    try {
      const { Terminal } = await import("xterm");
      await import("xterm/css/xterm.css");
      const { FitAddon } = await import("@xterm/addon-fit");

      const styles = getComputedStyle(document.documentElement);
      const term = new Terminal({
        cursorBlink: true,
        fontSize: 12,
        fontFamily: "'IBM Plex Mono', monospace",
        theme: {
          background: styles.getPropertyValue("--terminal-bg").trim() || "hsl(0, 12%, 10%)",
          foreground: styles.getPropertyValue("--terminal-fg").trim() || "hsl(40, 20%, 90%)",
          cursor: styles.getPropertyValue("--terminal-cursor").trim() || "hsl(348, 55%, 45%)",
        },
        scrollback: 10000,
      });

      const fitAddon = new FitAddon();
      term.loadAddon(fitAddon);
      term.open(termRef.current);
      fitAddon.fit();

      const ws = new WebSocket(
        buildWsUrl(`/api/v1/containers/${encodeURIComponent(containerId)}/exec`, { host }),
      );
      ws.binaryType = "arraybuffer";

      ws.onopen = () => {
        setTermError(null);
        term.writeln("\x1b[32mConnected to container terminal\x1b[0m\r\n");
      };

      ws.onmessage = async (event) => {
        if (typeof event.data === "string") {
          term.write(event.data);
          return;
        }

        if (event.data instanceof ArrayBuffer) {
          term.write(new Uint8Array(event.data));
          return;
        }

        if (event.data instanceof Blob) {
          const arrayBuffer = await event.data.arrayBuffer();
          term.write(new Uint8Array(arrayBuffer));
        }
      };

      ws.onerror = () => {
        setTermError("Failed to connect to terminal");
        term.writeln("\r\n\x1b[31mConnection error\x1b[0m");
      };

      ws.onclose = () => {
        term.writeln("\r\n\x1b[33mDisconnected\x1b[0m");
        setDisconnected(true);
      };

      term.onData((data) => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(data);
        }
      });

      const resizeObserver = new ResizeObserver(() => fitAddon.fit());
      resizeObserver.observe(termRef.current);

      return () => {
        resizeObserver.disconnect();
        ws.close();
        term.dispose();
      };
    } catch (err) {
      setTermError("Failed to load terminal");
      console.error("Terminal init error:", err);
    }
  }, [containerId, disabled, host, isRunning]);

  useEffect(() => {
    let cancelled = false;
    let cleanup: (() => void) | undefined;

    void initTerminal().then((result) => {
      if (cancelled) {
        result?.();
      } else {
        cleanup = result;
      }
    });

    return () => {
      cancelled = true;
      cleanup?.();
    };
  }, [initTerminal, reconnectKey]);

  const handleReconnect = () => {
    setTermError(null);
    setDisconnected(false);
    setReconnectKey((k) => k + 1);
  };

  if (disabled) {
    return (
      <div className="rounded-xl bg-surface-background-subtle/60 px-4 py-6 text-center text-sm text-content-subtle">
        Terminal access is disabled while the server is in read-only mode.
      </div>
    );
  }

  if (!isRunning) {
    return (
      <div className="rounded-xl bg-surface-background-subtle/60 px-4 py-6 text-center text-sm text-content-subtle">
        Start the container to open an interactive terminal session.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {termError && (
        <div className="flex items-center gap-2 text-sm text-feedback-danger-foreground bg-feedback-danger-foreground/10 rounded-lg px-3 py-2">
          <AlertCircle className="h-4 w-4 shrink-0" />
          {termError}
        </div>
      )}
      <div className="glass-panel rounded-xl overflow-hidden">
        <div className="flex items-center gap-2 border-b px-3 py-2 text-xs text-content-subtle">
          <TerminalSquare className="h-3.5 w-3.5" />
          Interactive shell
          {disconnected && (
            <Button
              size="default"
              appearance="ghost"
              className="ml-auto h-6 gap-1 text-xs"
              onClick={handleReconnect}
            >
              <RotateCw className="h-3 w-3" />
              Reconnect
            </Button>
          )}
        </div>
        <div ref={termRef} className="h-[50vh]" />
      </div>
    </div>
  );
}

export default ContainerDetail;
