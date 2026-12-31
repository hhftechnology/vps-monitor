import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Capacitor } from "@capacitor/core";
import {
  apiClient,
  clearAuthToken,
  clearConnectionProfile,
  getAuthToken,
  getConnectionProfile,
  setConnectionProfile,
  TOKEN_STORAGE_KEY,
  URL_ONLY_STORAGE_KEY,
  verifyConnection,
} from "@/lib/api-client";
import {
  buildConnectionCandidates,
  finalizeConnectionProfile,
  isExplicitHttpUrl,
  normalizeConnectionProfileDraft,
  parsePangolinAccessToken,
  type ConnectionMode,
  type ConnectionProfile,
  type ConnectionProfileDraft,
} from "@/lib/connection";

interface AuthState {
  isAuthenticated: boolean;
  isLoading: boolean;
  token: string | null;
  connectionProfile: ConnectionProfile | null;
}

interface LoginCredentials {
  username: string;
  password: string;
}

interface AuthContextType extends AuthState {
  login: (profileDraft: ConnectionProfileDraft, credentials?: LoginCredentials | null) => Promise<void>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextType | null>(null);

async function syncConnectionStateToNative(profile: ConnectionProfile | null, token: string | null) {
  if (!Capacitor.isNativePlatform()) return;
  try {
    const { BackgroundRunner } = await import("@capacitor/background-runner");
    await BackgroundRunner.dispatchEvent({
      label: "com.vps.monitor.mobile.check",
      event: "syncConnection",
      details: { profile, token },
    });
  } catch {
    // A missing native runner must not block foreground sign-in.
  }
}

function getValidationError(
  draft: ConnectionProfileDraft,
  credentials?: LoginCredentials | null,
): string | null {
  if (!draft.baseUrl) {
    return "Server URL is required.";
  }

  if (!draft.allowInsecure && isExplicitHttpUrl(draft.baseUrl)) {
    return "HTTPS is required in secure mode. Enable insecure mode only for trusted LAN servers.";
  }

  if (draft.mode === "proxy-basic" && (!draft.proxyUsername || !draft.proxyPassword)) {
    return "Proxy username and password are required.";
  }

  if (draft.mode === "pangolin" && !parsePangolinAccessToken(draft.pangolinToken)) {
    return "Pangolin access token must use the format tokenId.tokenSecret.";
  }

  if (credentials && (!credentials.username.trim() || !credentials.password.trim())) {
    return "Username and password are required.";
  }

  return null;
}

function getConnectionErrorMessage(
  error: unknown,
  mode: ConnectionMode,
  allowInsecure: boolean,
  inputUrl: string,
  stage: "verify" | "login",
): string {
  if (error instanceof Error && error.name === "AbortError") {
    return "Connection timed out. Check the address and ensure the server is reachable.";
  }

  if (error instanceof TypeError) {
    if (!allowInsecure && isExplicitHttpUrl(inputUrl)) {
      return "Could not reach the server. If using HTTP or a LAN address, enable Insecure/LAN Mode.";
    }

    return "Cannot reach server. Check the address, connection mode, and network path.";
  }

  if (error instanceof Error && "status" in error) {
    const status = Number((error as Error & { status?: number }).status);

    if (stage === "verify" && status === 401 && mode === "proxy-basic") {
      return "Proxy authentication failed. Check the proxy username and password.";
    }

    if (stage === "verify" && status === 401 && mode === "pangolin") {
      return "Pangolin authentication failed. Check the URL and access token.";
    }
  }

  if (error instanceof Error && error.message) {
    return error.message;
  }

  return "Connection failed";
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const [state, setState] = useState<AuthState>({
    isAuthenticated: false,
    isLoading: true,
    token: null,
    connectionProfile: null,
  });

  useEffect(() => {
    const token = getAuthToken() || null;
    const urlOnly = localStorage.getItem(URL_ONLY_STORAGE_KEY) === "1";
    const connectionProfile = getConnectionProfile();

    setState({
      isAuthenticated: Boolean(connectionProfile) && (Boolean(token) || urlOnly),
      isLoading: false,
      token,
      connectionProfile,
    });
  }, []);

  const login = useCallback(
    async (profileDraft: ConnectionProfileDraft, credentials?: LoginCredentials | null) => {
      const draft = normalizeConnectionProfileDraft(profileDraft);
      const validationError = getValidationError(draft, credentials);
      if (validationError) {
        throw new Error(validationError);
      }

      const candidates = buildConnectionCandidates(draft.baseUrl, draft.allowInsecure);
      if (candidates.length === 0) {
        throw new Error("Enter a valid server URL, domain, or IP address.");
      }

      let lastError: unknown = null;
      let lastErrorStage: "verify" | "login" = "verify";

      for (const candidate of candidates) {
        const resolvedProfile = finalizeConnectionProfile(draft, candidate);
        let currentStage: "verify" | "login" = "verify";

        try {
          await verifyConnection(resolvedProfile);
          currentStage = "login";

          if (credentials) {
            const data = await apiClient<{ token: string }>(
              "/api/v1/auth/login",
              {
                method: "POST",
                body: JSON.stringify({
                  username: credentials.username.trim(),
                  password: credentials.password,
                }),
                skipAuth: true,
                profile: resolvedProfile,
              },
            );

            setConnectionProfile(resolvedProfile);
            localStorage.setItem(TOKEN_STORAGE_KEY, data.token);
            localStorage.removeItem(URL_ONLY_STORAGE_KEY);
            queryClient.clear();
            await syncConnectionStateToNative(resolvedProfile, data.token);
            setState({
              isAuthenticated: true,
              isLoading: false,
              token: data.token,
              connectionProfile: resolvedProfile,
            });
            return;
          }

          setConnectionProfile(resolvedProfile);
          clearAuthToken();
          localStorage.setItem(URL_ONLY_STORAGE_KEY, "1");
          queryClient.clear();
          await syncConnectionStateToNative(resolvedProfile, null);
          setState({
            isAuthenticated: true,
            isLoading: false,
            token: null,
            connectionProfile: resolvedProfile,
          });
          return;
        } catch (error) {
          lastError = error;
          lastErrorStage = currentStage;
        }
      }

      throw new Error(
        getConnectionErrorMessage(
          lastError,
          draft.mode,
          draft.allowInsecure,
          draft.baseUrl,
          lastErrorStage,
        ),
      );
    },
    [queryClient],
  );

  const logout = useCallback(() => {
    clearAuthToken();
    localStorage.removeItem(URL_ONLY_STORAGE_KEY);
    clearConnectionProfile();
    queryClient.clear();
    void syncConnectionStateToNative(null, null);
    setState({
      isAuthenticated: false,
      isLoading: false,
      token: null,
      connectionProfile: null,
    });
  }, [queryClient]);

  return (
    <AuthContext.Provider value={{ ...state, login, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
