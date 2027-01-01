import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AuthProvider, useAuth } from "./auth-context";
import { clearConnectionProfile, getAuthToken } from "@/lib/api-client";
import type { ConnectionProfileDraft } from "@/lib/connection";

function createDraft(
  overrides: Partial<ConnectionProfileDraft> = {},
): ConnectionProfileDraft {
  return {
    mode: "direct",
    baseUrl: "",
    allowInsecure: false,
    proxyUsername: "",
    proxyPassword: "",
    pangolinToken: "",
    pangolinTokenParam: "p_token",
    ...overrides,
  };
}

function Harness({
  draft,
  credentials,
}: {
  draft: ConnectionProfileDraft;
  credentials?: { username: string; password: string } | null;
}) {
  const { connectionProfile, isAuthenticated, token, login, logout } = useAuth();

  return (
    <div>
      <button type="button" onClick={() => void login(draft, credentials ?? null)}>
        Login
      </button>
      <button type="button" onClick={logout}>
        Logout
      </button>
      <div data-testid="base-url">{connectionProfile?.baseUrl ?? ""}</div>
      <div data-testid="mode">{connectionProfile?.mode ?? ""}</div>
      <div data-testid="token">{token ?? ""}</div>
      <div data-testid="authenticated">{String(isAuthenticated)}</div>
    </div>
  );
}

describe("AuthProvider", () => {
  beforeEach(() => {
    clearConnectionProfile();
    localStorage.clear();
  });

  it("falls back from https to http when insecure mode is enabled", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ cpu: 12 }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      );

    render(
      <QueryClientProvider client={new QueryClient()}>
      <AuthProvider>
        <Harness draft={createDraft({ baseUrl: "10.0.0.1:6789", allowInsecure: true })} />
      </AuthProvider>
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Login" }));

    await waitFor(() => {
      expect(screen.getByTestId("base-url")).toHaveTextContent("http://10.0.0.1:6789");
    });

    expect(fetchSpy).toHaveBeenNthCalledWith(
      1,
      "https://10.0.0.1:6789/api/v1/system/stats",
      expect.objectContaining({ method: "GET" }),
    );
    expect(fetchSpy).toHaveBeenNthCalledWith(
      2,
      "http://10.0.0.1:6789/api/v1/system/stats",
      expect.objectContaining({ method: "GET" }),
    );
    expect(screen.getByTestId("authenticated")).toHaveTextContent("true");
  });

  it("keeps a proxy login and its bearer token in memory until logout", async () => {
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ cpu: 12 }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ token: "jwt-token" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      );

    render(
      <QueryClientProvider client={new QueryClient()}>
      <AuthProvider>
        <Harness
          draft={createDraft({
            mode: "proxy-basic",
            baseUrl: "proxy.example.com",
            proxyUsername: "alice",
            proxyPassword: "secret",
          })}
          credentials={{ username: "admin", password: "secret" }}
        />
      </AuthProvider>
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Login" }));

    await waitFor(() => {
      expect(screen.getByTestId("token")).toHaveTextContent("jwt-token");
    });

    expect(getAuthToken()).toBe("jwt-token");
    expect(localStorage.getItem("vps-monitor-connection-profile")).toBeNull();
    expect(localStorage.getItem("vps-monitor-token")).toBeNull();
    expect(localStorage.getItem("vps-monitor-url-only")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Logout" }));
    expect(getAuthToken()).toBe("");
  });

  it.each(["proxy-basic", "pangolin", "unknown"])("clears a legacy %s session without falling back to direct", (mode) => {
    localStorage.setItem("vps-monitor-connection-profile", JSON.stringify(createDraft({
      mode: mode as ConnectionProfileDraft["mode"], proxyPassword: "secret", pangolinToken: "id.value",
    })));
    localStorage.setItem("vps-monitor-api-url", "https://legacy.example.com");
    localStorage.setItem("vps-monitor-token", "legacy-jwt");
    localStorage.setItem("vps-monitor-url-only", "1");
    render(
      <QueryClientProvider client={new QueryClient()}>
        <AuthProvider><Harness draft={createDraft()} /></AuthProvider>
      </QueryClientProvider>,
    );
    expect(screen.getByTestId("authenticated")).toHaveTextContent("false");
    expect(screen.getByTestId("token")).toBeEmptyDOMElement();
    for (const key of ["connection-profile", "api-url", "token", "url-only"]) {
      expect(localStorage.getItem("vps-monitor-" + key)).toBeNull();
    }
  });

  it("migrates legacy url-only storage into the new profile shape on boot", () => {
    localStorage.setItem("vps-monitor-api-url", "https://legacy.example.com");
    localStorage.setItem("vps-monitor-url-only", "1");

    render(
      <QueryClientProvider client={new QueryClient()}>
      <AuthProvider>
        <Harness draft={createDraft()} />
      </AuthProvider>
      </QueryClientProvider>,
    );

    expect(screen.getByTestId("base-url")).toHaveTextContent("https://legacy.example.com");
    expect(screen.getByTestId("mode")).toHaveTextContent("direct");
    expect(screen.getByTestId("authenticated")).toHaveTextContent("true");
  });

  it("clears profile and token on logout", async () => {
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ cpu: 12 }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ token: "jwt-token" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      );

    render(
      <QueryClientProvider client={new QueryClient()}>
      <AuthProvider>
        <Harness
          draft={createDraft({ baseUrl: "monitor.example.com" })}
          credentials={{ username: "admin", password: "secret" }}
        />
      </AuthProvider>
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Login" }));

    await waitFor(() => {
      expect(screen.getByTestId("authenticated")).toHaveTextContent("true");
    });

    expect(localStorage.getItem("vps-monitor-api-url")).toBe("https://monitor.example.com");
    expect(localStorage.getItem("vps-monitor-token")).toBe("jwt-token");
    fireEvent.click(screen.getByRole("button", { name: "Logout" }));

    await waitFor(() => {
      expect(screen.getByTestId("authenticated")).toHaveTextContent("false");
    });

    expect(localStorage.getItem("vps-monitor-connection-profile")).toBeNull();
    expect(localStorage.getItem("vps-monitor-token")).toBeNull();
  });
});
