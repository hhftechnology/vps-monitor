import { API_BASE_URL } from "@/types/api";
const TOKEN_KEY = "vps-monitor_auth_token";

export async function authenticatedFetch(
	input: RequestInfo | URL,
	init?: RequestInit,
): Promise<Response> {
	const target = new URL(input instanceof Request ? input.url : input, window.location.href);
    const api = new URL(API_BASE_URL, window.location.href);
    if (target.origin !== api.origin || !/^https?:$/.test(target.protocol)) {
        throw new Error("Unexpected API origin");
    }
    const token = localStorage.getItem(TOKEN_KEY);

	const headers =
		input instanceof Request ? new Headers(input.headers) : new Headers();

	if (init?.headers) {
		const initHeaders = new Headers(init.headers);
		initHeaders.forEach((value, key) => {
			headers.set(key, value);
		});
	}

	if (token) {
		headers.set("Authorization", `Bearer ${token}`);
	}

	const response = await fetch(input, {
		...init,
		headers,
	});

	// Handle 401 Unauthorized - token expired or invalid: clear the token and
	// send the user to the login page (unless already there).
	if (response.status === 401) {
		localStorage.removeItem(TOKEN_KEY);

		if (window.location.pathname !== "/login") {
			window.location.href = loginUrl();
		}
	}

	return response;
}

export async function readJson<T>(response: Response): Promise<T> {
	// SAFETY: server/Dockerfile bundles this frontend with the API, so a response
	// body always matches the Go handler struct the caller names as T.
	return (await response.json()) as T;
}

// The login page sends the user back to the page they were on.
export function loginUrl(): string {
	const back = window.location.pathname + window.location.search;
	return back === "/"
		? "/login"
		: `/login?redirect=${encodeURIComponent(back)}`;
}

// Only same-site paths, so the parameter can't send a user elsewhere.
// Browsers read a backslash as a slash, so "/\host" counts as "//host".
export function safeRedirect(value: string | undefined): string {
	return value?.startsWith("/") &&
		!value.startsWith("//") &&
		!value.includes("\\") &&
        !/[\r\n\t]/.test(value)
		? value
		: "/";
}

export function getAuthToken(): string | null {
	return localStorage.getItem(TOKEN_KEY);
}

export function setAuthToken(token: string): void {
	localStorage.setItem(TOKEN_KEY, token);
}

export function removeAuthToken(): void {
	localStorage.removeItem(TOKEN_KEY);
}
