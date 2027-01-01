/// <reference types="node" />
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";

const source = readFileSync("public/background.js", "utf8");
const legacyKey = "vps-monitor-background-connection";

function runner() {
  type Listener = (resolve: () => void, reject: () => void, details?: unknown) => void | Promise<void>;
  const handlers = new Map<string, Listener>();
  const kv = new Map<string, string>();
  const fetch = vi.fn().mockResolvedValue({ ok: false });
  runInNewContext(source, {
    addEventListener: (name: string, callback: Listener) => handlers.set(name, callback),
    CapacitorKV: {
      get: (key: string) => kv.get(key),
      set: (key: string, value: string) => kv.set(key, value),
      remove: (key: string) => kv.delete(key),
    },
    fetch,
    URL,
  });
  const emit = (name: string, details?: unknown) => handlers.get(name)!(vi.fn(), vi.fn(), details);
  return { emit, kv, fetch };
}

describe("native alert checks", () => {
  it("drops legacy credentials before a scheduled check can use them", async () => {
    const { emit, kv, fetch } = runner();
    kv.set(legacyKey, JSON.stringify({ profile: { mode: "proxy-basic", proxyPassword: "secret" } }));
    await emit("checkAlerts");
    expect(kv.has(legacyKey)).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each(["proxy-basic", "pangolin"])("disables polling when switching from Direct to %s", async mode => {
    const { emit, kv, fetch } = runner();
    const baseUrl = "https://monitor.example";
    await emit("syncConnection", {
      profile: { mode: "direct", baseUrl, proxyPassword: "secret", pangolinToken: "id.value" },
      token: "test-session",
    });
    expect([...kv.values()]).toEqual([JSON.stringify({ baseUrl, token: "test-session" })]);
    await emit("checkAlerts");
    expect(fetch).toHaveBeenCalledWith(baseUrl + "/api/v1/alerts", {
      headers: expect.objectContaining({ Authorization: "Bearer test-session" }),
    });
    await emit("syncConnection", {
      profile: { mode, baseUrl, proxyPassword: "secret", pangolinToken: "id.value" },
    });
    await emit("checkAlerts");
    expect(kv.size).toBe(0);
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
