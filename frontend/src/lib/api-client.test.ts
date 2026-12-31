import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { authenticatedFetch, safeRedirect } from "./api-client";

const TOKEN_KEY = "vps-monitor_auth_token";

const fetchMock =
	vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>();
const originalLocation = window.location;

function stubLocation(pathname: string, search = "") {
	Object.defineProperty(window, "location", {
		value: { pathname, search, href: `http://localhost${pathname}${search}` },
		writable: true,
		configurable: true,
	});
}

beforeEach(() => {
	vi.stubGlobal("fetch", fetchMock);
	localStorage.clear();
	stubLocation("/");
});

afterEach(() => {
	vi.unstubAllGlobals();
	fetchMock.mockReset();
	Object.defineProperty(window, "location", {
		value: originalLocation,
		writable: true,
		configurable: true,
	});
});

describe("authenticatedFetch", () => {
    it("does not send credentials to an untrusted origin", async () => {
        localStorage.setItem(TOKEN_KEY, "example");
        await expect(authenticatedFetch("//another.example/api/v1")).rejects.toThrow("Unexpected API origin");
        expect(fetchMock).not.toHaveBeenCalled();
    });
	it("attaches the stored token as a Bearer header", async () => {
		localStorage.setItem(TOKEN_KEY, "my-token");
		fetchMock.mockResolvedValue(new Response("ok", { status: 200 }));

		await authenticatedFetch("/api/v1/containers");

		const headers = new Headers(fetchMock.mock.calls[0][1]?.headers);
		expect(headers.get("Authorization")).toBe("Bearer my-token");
	});

	it("clears the token and redirects to /login on 401", async () => {
		localStorage.setItem(TOKEN_KEY, "expired-token");
		fetchMock.mockResolvedValue(new Response("unauthorized", { status: 401 }));

		await authenticatedFetch("/api/v1/containers");

		expect(localStorage.getItem(TOKEN_KEY)).toBeNull();
		expect(window.location.href).toBe("/login");
	});

	it("sends the user back to the page they were on after login", async () => {
		stubLocation("/containers/web/logs", "?host=prod");
		fetchMock.mockResolvedValue(new Response("unauthorized", { status: 401 }));

		await authenticatedFetch("/api/v1/containers");

		expect(window.location.href).toBe(
			`/login?redirect=${encodeURIComponent("/containers/web/logs?host=prod")}`,
		);
	});

	it("does not redirect when already on /login", async () => {
		stubLocation("/login");
		fetchMock.mockResolvedValue(new Response("unauthorized", { status: 401 }));

		await authenticatedFetch("/api/v1/containers");

		expect(window.location.href).toBe("http://localhost/login");
	});

	it("never issues an empty-credential login probe", async () => {
		fetchMock.mockResolvedValue(new Response("unauthorized", { status: 401 }));

		await authenticatedFetch("/api/v1/containers?since=1h");

		// Only the original request goes out - no follow-up POST probing
		// /auth/login with empty credentials.
		expect(fetchMock).toHaveBeenCalledTimes(1);
		expect(fetchMock.mock.calls[0][0]).toBe("/api/v1/containers?since=1h");
	});

	it("passes non-401 responses through untouched", async () => {
		localStorage.setItem(TOKEN_KEY, "my-token");
		fetchMock.mockResolvedValue(new Response("boom", { status: 500 }));

		const response = await authenticatedFetch("/api/v1/containers");

		expect(response.status).toBe(500);
		expect(localStorage.getItem(TOKEN_KEY)).toBe("my-token");
		expect(window.location.href).toBe("http://localhost/");
	});
});

describe("safeRedirect", () => {
	it("keeps same-site paths", () => {
		expect(safeRedirect("/containers/web/logs?host=prod")).toBe(
			"/containers/web/logs?host=prod",
		);
	});

	it("falls back to the dashboard for anything else", () => {
		for (const value of [
			"//evil.example",
			"/\\evil.example",
			"https://evil.example",
			"",
			undefined,
		]) {
			expect(safeRedirect(value)).toBe("/");
		}
	});
});
