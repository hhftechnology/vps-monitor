import { useCallback, useEffect, useRef, useState } from "react";

import { buildWsUrl } from "@/lib/api-client";

export interface ContainerStatsSample {
  cpu_percent: number;
  memory_usage: number;
  memory_limit: number;
  memory_percent: number;
  network_rx: number;
  network_tx: number;
  block_read: number;
  block_write: number;
  pids: number;
}

export interface ContainerStatsHistoryPoint extends ContainerStatsSample {
  receivedAt: number;
}

function isContainerStatsSample(
  payload: ContainerStatsSample | { error?: string },
): payload is ContainerStatsSample {
  return typeof (payload as ContainerStatsSample).cpu_percent === "number";
}

interface UseContainerStatsStreamOptions {
  containerId: string;
  host: string;
  enabled?: boolean;
  historyLength?: number;
}

const DEFAULT_HISTORY_LENGTH = 60;
const MAX_RECONNECT_DELAY = 30000;

export function useContainerStatsStream({
  containerId,
  host,
  enabled = true,
  historyLength = DEFAULT_HISTORY_LENGTH,
}: UseContainerStatsStreamOptions) {
  const [stats, setStats] = useState<ContainerStatsSample | null>(null);
  const [history, setHistory] = useState<ContainerStatsHistoryPoint[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [isConnected, setIsConnected] = useState(false);
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectAttemptRef = useRef(0);
  const reconnectTimerRef = useRef<number | null>(null);
  const intentionalCloseRef = useRef(false);

  const clearReconnectTimer = useCallback(() => {
    if (reconnectTimerRef.current !== null) {
      clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
  }, []);

  const disconnect = useCallback(() => {
    intentionalCloseRef.current = true;
    clearReconnectTimer();
    wsRef.current?.close();
    wsRef.current = null;
    setIsConnected(false);
  }, [clearReconnectTimer]);

  const connect = useCallback(() => {
    if (!containerId || !host || wsRef.current?.readyState === WebSocket.OPEN) {
      return;
    }

    // Close any existing connection
    if (wsRef.current) {
      wsRef.current.close();
      wsRef.current = null;
    }

    intentionalCloseRef.current = false;

    const ws = new WebSocket(
      buildWsUrl(`/api/v1/containers/${encodeURIComponent(containerId)}/stats`, {
        host,
      }),
    );

    ws.onopen = () => {
      setError(null);
      setIsConnected(true);
      reconnectAttemptRef.current = 0;
    };

    ws.onmessage = (event) => {
      try {
        const payload = JSON.parse(event.data) as ContainerStatsSample | { error?: string };
        if ("error" in payload && payload.error) {
          setError(payload.error);
          return;
        }

        if (!isContainerStatsSample(payload)) {
          setError("Unexpected stats payload");
          return;
        }

        setStats(payload);
        setHistory((prev) => [...prev, { ...payload, receivedAt: Date.now() }].slice(-historyLength));
      } catch {
        setError("Failed to parse stats data");
      }
    };

    ws.onerror = () => {
      setError("Failed to connect to stats stream");
      setIsConnected(false);
    };

    ws.onclose = () => {
      setIsConnected(false);
      wsRef.current = null;

      // Auto-reconnect with exponential backoff if not intentionally closed
      if (!intentionalCloseRef.current) {
        const delay = Math.min(1000 * 2 ** reconnectAttemptRef.current, MAX_RECONNECT_DELAY);
        reconnectTimerRef.current = window.setTimeout(() => {
          reconnectAttemptRef.current++;
          connect();
        }, delay);
      }
    };

    wsRef.current = ws;
  }, [containerId, host, historyLength]);

  useEffect(() => {
    if (!enabled || !containerId || !host) {
      disconnect();
      return;
    }

    connect();

    return () => disconnect();
  }, [connect, containerId, disconnect, enabled, host]);

  // Listen for app lifecycle events
  useEffect(() => {
    if (!enabled) return;

    const handlePause = () => {
      intentionalCloseRef.current = true;
      clearReconnectTimer();
      wsRef.current?.close();
    };

    const handleResume = () => {
      intentionalCloseRef.current = false;
      reconnectAttemptRef.current = 0;
      connect();
    };

    document.addEventListener("app:pause", handlePause);
    document.addEventListener("app:resume", handleResume);

    return () => {
      document.removeEventListener("app:pause", handlePause);
      document.removeEventListener("app:resume", handleResume);
    };
  }, [enabled, connect, clearReconnectTimer]);

  return {
    stats,
    history,
    error,
    isConnected,
    connect,
    disconnect,
  };
}
