import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  apiClient,
  buildApiUrl,
  buildWsUrl,
  CONNECTION_PROFILE_STORAGE_KEY,
  setConnectionProfile,
  verifyConnection,
} from "./api-client";
import type { ConnectionProfile } from "@/lib/connection";

function createProfile(overrides: Partial<ConnectionProfile> = {}): ConnectionProfile {
  return {
    mode: "direct",
    baseUrl: "https://monitor.example",
    allowInsecure: false,
    proxyUsername: "",
    proxyPassword: "",
    pangolinToken: "",
    pangolinTokenParam: "p_token",
    ...overrides,
  };
}

describe("api-client", () => {
  beforeEach(() => {
    localStorage.clear();
    setConnectionProfile(createProfile());
  });

  it("builds HTTP API URLs with query params", () => {
    expect(buildApiUrl("/api/v1/images/pull", { host: "alpha", image: "nginx:latest" })).toBe(
      "https://monitor.example/api/v1/images/pull?host=alpha&image=nginx%3Alatest",
    );
  });

  it("adds a token query parameter to HTTP requests in proxy mode", () => {
    localStorage.setItem("vps-monitor-token", "secret-token");
    setConnectionProfile(
      createProfile({
        mode: "proxy-basic",
        proxyUsername: "alice",
        proxyPassword: "secret",
      }),
    );

    expect(buildApiUrl("/api/v1/containers")).toBe(
      "https://monitor.example/api/v1/containers?token=secret-token",
    );
  });

  it("builds websocket URLs and includes the auth token", () => {
    localStorage.setItem("vps-monitor-token", "secret-token");

    expect(buildWsUrl("/api/v1/containers/abc/stats", { host: "alpha" })).toBe(
      "wss://monitor.example/api/v1/containers/abc/stats?host=alpha&token=secret-token",
    );
  });

  it("embeds proxy credentials in websocket URLs", () => {
    setConnectionProfile(
      createProfile({
        mode: "proxy-basic",
        proxyUsername: "alice",
        proxyPassword: "secret",
      }),
    );

    expect(buildWsUrl("/api/v1/containers/abc/stats")).toBe(
      "wss://alice:secret@monitor.example/api/v1/containers/abc/stats",
    );
  });

  it("adds Pangolin token query params to websocket URLs", () => {
    setConnectionProfile(
      createProfile({
        mode: "pangolin",
        pangolinToken: "pp6evkhe.3kyqq4a7eay6rp6ow6dacallhm",
        pangolinTokenParam: "custom_token",
      }),
    );

    expect(buildWsUrl("/api/v1/containers/abc/stats")).toBe(
      "wss://monitor.example/api/v1/containers/abc/stats?custom_token=pp6evkhe.3kyqq4a7eay6rp6ow6dacallhm",
    );
  });

  it("sends basic auth headers for proxy mode requests", async () => {
    setConnectionProfile(
      createProfile({
        mode: "proxy-basic",
        proxyUsername: "alice",
        proxyPassword: "secret",
      }),
    );
    localStorage.setItem("vps-monitor-token", "secret-token");

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    await apiClient("/api/v1/containers");

    expect(fetchSpy).toHaveBeenCalledWith(
      "https://monitor.example/api/v1/containers?token=secret-token",
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: "Basic YWxpY2U6c2VjcmV0",
        }),
      }),
    );
  });

  it("sends Pangolin headers on every request", async () => {
    setConnectionProfile(
      createProfile({
        mode: "pangolin",
        pangolinToken: "pp6evkhe.3kyqq4a7eay6rp6ow6dacallhm",
        pangolinTokenParam: "custom_token",
      }),
    );

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    await apiClient("/api/v1/containers");

    expect(fetchSpy).toHaveBeenCalledWith(
      "https://monitor.example/api/v1/containers",
      expect.objectContaining({
        headers: expect.objectContaining({
          "P-Access-Token-Id": "pp6evkhe",
          "P-Access-Token": "3kyqq4a7eay6rp6ow6dacallhm",
        }),
      }),
    );
  });

  it("surfaces JSON API errors", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ error: "Operation not allowed in read-only mode" }), {
        status: 403,
        headers: { "Content-Type": "application/json" },
      }),
    );

    await expect(apiClient("/api/v1/containers")).rejects.toThrow(
      "Operation not allowed in read-only mode",
    );
  });

  it("verifies connection using the shared profile", async () => {
    setConnectionProfile(
      createProfile({
        mode: "pangolin",
        pangolinToken: "pp6evkhe.3kyqq4a7eay6rp6ow6dacallhm",
      }),
    );

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ cpu: 12 }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    await verifyConnection(createProfile({
      mode: "pangolin",
      pangolinToken: "pp6evkhe.3kyqq4a7eay6rp6ow6dacallhm",
    }));

    expect(fetchSpy).toHaveBeenCalledWith(
      "https://monitor.example/api/v1/system/stats",
      expect.objectContaining({
        headers: expect.objectContaining({
          "P-Access-Token-Id": "pp6evkhe",
          "P-Access-Token": "3kyqq4a7eay6rp6ow6dacallhm",
        }),
        method: "GET",
      }),
    );
  });

  it("persists the serialized connection profile", () => {
    const profile = createProfile({
      mode: "proxy-basic",
      proxyUsername: "alice",
      proxyPassword: "secret",
    });

    setConnectionProfile(profile);

    expect(JSON.parse(localStorage.getItem(CONNECTION_PROFILE_STORAGE_KEY) || "{}")).toMatchObject(
      {
        mode: "proxy-basic",
        proxyUsername: "alice",
        proxyPassword: "secret",
      },
    );
  });
});
