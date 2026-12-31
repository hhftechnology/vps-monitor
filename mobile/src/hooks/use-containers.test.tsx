import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { setApiBaseUrl } from "@/lib/api-client";
import { useContainerAction, useContainers } from "./use-containers";

const storage = new Map<string, string>();

describe("useContainerAction", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    storage.clear();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => {
        storage.set(key, value);
      },
      removeItem: (key: string) => {
        storage.delete(key);
      },
      clear: () => {
        storage.clear();
      },
    });
    setApiBaseUrl("https://monitor.example");
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ message: "ok" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      ),
    );
  });

  it("uses POST for container remove actions", async () => {
    const queryClient = new QueryClient({
      defaultOptions: { mutations: { retry: false }, queries: { retry: false } },
    });

    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );

    const { result } = renderHook(() => useContainerAction(), { wrapper });

    result.current.mutate({ id: "abc123", action: "remove", host: "host-1" });

    await waitFor(() => {
      expect(fetch).toHaveBeenCalled();
    });

    const [url, init] = vi.mocked(fetch).mock.calls[0];
    expect(url).toBe("https://monitor.example/api/v1/containers/abc123/remove?host=host-1");
    expect(init?.method).toBe("POST");
  });

  it("maps historical stats from the container list response", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({
          containers: [{
            id: "abc123",
            names: ["/web"],
            image: "nginx",
            image_id: "sha256:1",
            command: "nginx",
            created: 123,
            state: "running",
            status: "Up",
            host: "host-1",
            historical_stats: {
              cpu_1h: 10,
              memory_1h: 20,
              cpu_12h: 30,
              memory_12h: 40,
            },
          }],
          hosts: ["host-1"],
          readOnly: false,
        }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      ),
    );

    const queryClient = new QueryClient({
      defaultOptions: { mutations: { retry: false }, queries: { retry: false } },
    });

    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );

    const { result } = renderHook(() => useContainers(), { wrapper });

    await waitFor(() => {
      expect(result.current.data?.containers[0]?.historicalStats?.cpu_12h).toBe(30);
    });
  });
});
