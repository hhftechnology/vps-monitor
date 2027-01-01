import {
  createDefaultConnectionProfileDraft,
  finalizeConnectionProfile,
  isConnectionDraftComplete,
  isValidHttpUrl,
  normalizeConnectionProfileDraft,
  parsePangolinAccessToken,
  type ConnectionProfile,
} from "@/lib/connection";

interface ApiOptions extends RequestInit {
  skipAuth?: boolean;
  timeout?: number;
  profile?: ConnectionProfile | null;
}

interface BuildUrlOptions {
  profile?: ConnectionProfile | null;
  includeToken?: boolean;
}

interface BuildHeadersOptions {
  headers?: HeadersInit;
  profile?: ConnectionProfile | null;
  includeAppAuth?: boolean;
}

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
    this.name = "ApiError";
  }
}

export const API_URL_STORAGE_KEY = "vps-monitor-api-url";
export const TOKEN_STORAGE_KEY = "vps-monitor-token";
export const URL_ONLY_STORAGE_KEY = "vps-monitor-url-only";
export const CONNECTION_PROFILE_STORAGE_KEY = "vps-monitor-connection-profile";

// Transport credentials and their associated backend session never leave memory.
let transportSession: { profile: ConnectionProfile; token: string | null } | null = null;

function headersToRecord(headers?: HeadersInit): Record<string, string> {
  if (!headers) {
    return {};
  }

  if (headers instanceof Headers) {
    const record: Record<string, string> = {};
    headers.forEach((value, key) => {
      record[key] = value;
    });
    return record;
  }

  if (Array.isArray(headers)) {
    return Object.fromEntries(headers);
  }

  return Object.fromEntries(
    Object.entries(headers).map(([key, value]) => [key, String(value)]),
  );
}

function encodeBase64(value: string): string {
  if (typeof globalThis.btoa === "function") {
    return globalThis.btoa(value);
  }

  throw new Error("Base64 encoding is not available in this environment");
}

function resolveConnectionProfile(profile?: ConnectionProfile | null): ConnectionProfile {
  const current = profile === undefined ? getConnectionProfile() : profile;
  if (!current || !isConnectionDraftComplete(current) || !isValidHttpUrl(current.baseUrl)) {
    throw new Error("Please reconnect to the server.");
  }
  return current;
}

function appendQueryValue(
  url: URL,
  key: string,
  value: string | number | boolean | undefined,
) {
  if (value === undefined || value === "") {
    return;
  }

  url.searchParams.set(key, String(value));
}

async function readErrorMessage(res: Response) {
  const contentType = res.headers.get("content-type") || "";

  if (contentType.includes("application/json")) {
    try {
      const data = (await res.json()) as { error?: string; message?: string };
      return data.error || data.message || `Request failed with status ${res.status}`;
    } catch {
      return `Request failed with status ${res.status}`;
    }
  }

  const text = await res.text().catch(() => "");
  return text || `Request failed with status ${res.status}`;
}

export async function apiClient<T = unknown>(
  endpoint: string,
  options: ApiOptions = {},
): Promise<T> {
  const {
    skipAuth = false,
    timeout = 30000,
    headers: customHeaders,
    profile,
    ...rest
  } = options;

  const resolvedProfile = resolveConnectionProfile(profile);
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeout);

  try {
    const res = await fetch(
      buildApiUrl(endpoint, undefined, {
        profile: resolvedProfile,
        includeToken: !skipAuth,
      }),
      {
        headers: {
          "Content-Type": "application/json",
          ...buildAuthHeaders({
            headers: customHeaders,
            profile: resolvedProfile,
            includeAppAuth: !skipAuth,
          }),
        },
        signal: controller.signal,
        ...rest,
      },
    );

    if (res.status === 401 && !skipAuth) {
      clearConnectionProfile();
      window.location.href = "/login";
      throw new ApiError(401, "Unauthorized");
    }

    if (!res.ok) {
      throw new ApiError(res.status, await readErrorMessage(res));
    }

    if (res.headers.get("content-type")?.includes("application/json")) {
      return res.json();
    }

    return res.text() as unknown as T;
  } finally {
    clearTimeout(timeoutId);
  }
}

export function buildAuthHeaders({
  headers,
  profile,
  includeAppAuth = true,
}: BuildHeadersOptions = {}): Record<string, string> {
  const resolvedProfile = resolveConnectionProfile(profile);
  const mergedHeaders = headersToRecord(headers);
  const token = includeAppAuth ? getAuthToken() : "";

  if (resolvedProfile?.mode === "proxy-basic") {
    mergedHeaders.Authorization = `Basic ${encodeBase64(
      `${resolvedProfile.proxyUsername}:${resolvedProfile.proxyPassword}`,
    )}`;
    return mergedHeaders;
  }

  if (resolvedProfile?.mode === "pangolin") {
    const pangolinToken = parsePangolinAccessToken(resolvedProfile.pangolinToken);
    if (pangolinToken) {
      mergedHeaders["P-Access-Token-Id"] = pangolinToken.id;
      mergedHeaders["P-Access-Token"] = pangolinToken.token;
    }
  }

  if (token) {
    mergedHeaders.Authorization = `Bearer ${token}`;
  }

  return mergedHeaders;
}

export async function verifyConnection(
  profile: ConnectionProfile,
  options: { timeout?: number } = {},
) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), options.timeout ?? 10000);

  try {
    const response = await fetch(
      buildApiUrl("/api/v1/system/stats", undefined, {
        profile,
        includeToken: false,
      }),
      {
        method: "GET",
        headers: buildAuthHeaders({
          profile,
          includeAppAuth: false,
        }),
        signal: controller.signal,
      },
    );

    if (!response.ok) {
      throw new ApiError(response.status, await readErrorMessage(response));
    }
  } finally {
    clearTimeout(timeoutId);
  }
}

export function setConnectionProfile(profile: ConnectionProfile, token: string | null = null) {
  resolveConnectionProfile(profile);
  clearConnectionProfile();
  if (profile.mode !== "direct") {
    transportSession = { profile: finalizeConnectionProfile(profile), token };
    return;
  }
  localStorage.setItem(API_URL_STORAGE_KEY, profile.baseUrl);
  if (token) localStorage.setItem(TOKEN_STORAGE_KEY, token);
  else localStorage.setItem(URL_ONLY_STORAGE_KEY, "1");
}

export function getConnectionProfile(): ConnectionProfile | null {
  if (transportSession) return transportSession.profile;
  const legacy = localStorage.getItem(CONNECTION_PROFILE_STORAGE_KEY);
  const baseUrl = localStorage.getItem(API_URL_STORAGE_KEY);
  if (legacy !== null) {
    // Older versions wrote both the full profile and a URL. A URL on its
    // own would silently downgrade a protected connection to Direct.
    try {
      const saved = JSON.parse(legacy);
      if (saved?.mode !== "direct" || saved.baseUrl !== baseUrl) {
        clearConnectionProfile();
        return null;
      }
      localStorage.removeItem(CONNECTION_PROFILE_STORAGE_KEY);
    } catch {
      clearConnectionProfile();
      return null;
    }
  }
  if (!baseUrl || !isValidHttpUrl(baseUrl)) {
    clearConnectionProfile();
    return null;
  }
  return normalizeConnectionProfileDraft({ baseUrl, allowInsecure: baseUrl.startsWith("http:") });
}

export function clearConnectionProfile() {
  transportSession = null;
  localStorage.removeItem(TOKEN_STORAGE_KEY);
  localStorage.removeItem(URL_ONLY_STORAGE_KEY);
  localStorage.removeItem(CONNECTION_PROFILE_STORAGE_KEY);
  localStorage.removeItem(API_URL_STORAGE_KEY);
}

export function setApiBaseUrl(url: string) {
  const currentProfile = getConnectionProfile() ?? createDefaultConnectionProfileDraft();
  const nextProfile = finalizeConnectionProfile(
    normalizeConnectionProfileDraft({
      ...currentProfile,
      mode: currentProfile.mode ?? "direct",
      baseUrl: url,
    }),
  );

  setConnectionProfile(nextProfile);
}

export function getApiBaseUrl(): string {
  return getConnectionProfile()?.baseUrl || "";
}

export function getAuthToken(): string {
  if (transportSession) return transportSession.token ?? "";
  return localStorage.getItem(TOKEN_STORAGE_KEY) || "";
}

export function buildApiUrl(
  endpoint: string,
  query?: Record<string, string | number | boolean | undefined>,
  options: BuildUrlOptions = {},
) {
  const resolvedProfile = resolveConnectionProfile(options.profile);
  const url = new URL(endpoint, `${resolvedProfile.baseUrl}/`);

  if (query) {
    for (const [key, value] of Object.entries(query)) {
      appendQueryValue(url, key, value);
    }
  }

  if (options.includeToken !== false && resolvedProfile?.mode === "proxy-basic") {
    const token = getAuthToken();
    if (token) {
      url.searchParams.set("token", token);
    }
  }

  return url.toString();
}

export function buildWsUrl(
  endpoint: string,
  query?: Record<string, string | number | boolean | undefined>,
  options: { includeToken?: boolean; profile?: ConnectionProfile | null } = {},
) {
  const resolvedProfile = resolveConnectionProfile(options.profile);
  const url = new URL(endpoint, `${resolvedProfile.baseUrl}/`);

  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";

  if (query) {
    for (const [key, value] of Object.entries(query)) {
      appendQueryValue(url, key, value);
    }
  }

  if (options.includeToken !== false) {
    const token = getAuthToken();
    if (token) {
      url.searchParams.set("token", token);
    }
  }

  if (resolvedProfile?.mode === "proxy-basic") {
    url.username = resolvedProfile.proxyUsername;
    url.password = resolvedProfile.proxyPassword;
  }

  if (resolvedProfile?.mode === "pangolin") {
    const pangolinToken = parsePangolinAccessToken(resolvedProfile.pangolinToken);
    if (pangolinToken) {
      url.searchParams.set(
        resolvedProfile.pangolinTokenParam || "p_token",
        pangolinToken.combined,
      );
    }
  }

  return url.toString();
}
