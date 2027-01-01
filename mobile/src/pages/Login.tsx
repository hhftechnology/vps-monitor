import { IconButton } from "@/components/IconButton";
import { BrandMark } from "@/components/BrandMark";
import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@/contexts/auth-context";
import { useTheme } from "@/contexts/theme-context";
import { Button } from "@/design-system/components/Button";
import { Input } from "@/design-system/components/Input";

import { Switch } from "@/design-system/components/Switch";
import {
  DEFAULT_PANGOLIN_TOKEN_PARAM,
  createDefaultConnectionProfileDraft,
  isConnectionDraftComplete,
  normalizeConnectionProfileDraft,
  type ConnectionMode,
  type ConnectionProfileDraft,
} from "@/lib/connection";
import {
  Eye,
  EyeOff,
  Link,
  Moon,
  ShieldCheck,
  Sun,
} from "lucide-react";

type AppAuthMode = "url" | "auth";

function updateDraft<K extends keyof ConnectionProfileDraft>(
  draft: ConnectionProfileDraft,
  key: K,
  value: ConnectionProfileDraft[K],
) {
  return normalizeConnectionProfileDraft({
    ...draft,
    [key]: value,
  });
}

const Login = () => {
  const { login } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const navigate = useNavigate();

  const [appAuthMode, setAppAuthMode] = useState<AppAuthMode>("auth");
  const [connectionDraft, setConnectionDraft] = useState<ConnectionProfileDraft>(
    createDefaultConnectionProfileDraft(),
  );
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showAdvancedTokenParam, setShowAdvancedTokenParam] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const canSubmit = useMemo(() => {
    if (!isConnectionDraftComplete(connectionDraft)) {
      return false;
    }

    if (appAuthMode === "auth") {
      return Boolean(username.trim() && password);
    }

    return true;
  }, [appAuthMode, connectionDraft, password, username]);

  const modeTitle =
    connectionDraft.mode === "pangolin" ? "Pangolin URL" : "Server URL";
  const urlPlaceholder =
    connectionDraft.mode === "pangolin"
      ? "pangolin.example.com"
      : connectionDraft.allowInsecure
        ? "192.168.1.100:6789"
        : "your-server.example.com";

  const handleModeChange = (mode: ConnectionMode) => {
    setError("");
    setConnectionDraft((current) =>
      normalizeConnectionProfileDraft({
        ...current,
        mode,
      }),
    );
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError("");
    setLoading(true);

    try {
      await login(
        connectionDraft,
        appAuthMode === "auth" ? { username, password } : null,
      );
      navigate("/");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Connection failed");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-surface-canvas">
      <div
        className="absolute right-4"
        style={{ top: "max(1rem, env(safe-area-inset-top, 1rem))" }}
      >
        <IconButton aria-label={theme === "dark" ? "Use light theme" : "Use dark theme"} onClick={toggleTheme}>
          {theme === "dark" ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
        </IconButton>
      </div>

      <div className="flex-1 flex items-center justify-center p-4">
        <div className="w-full max-w-sm animate-fade-in">
          <div className="text-center mb-8">
            <BrandMark className="mx-auto mb-4 w-24" />
            <h1 className="text-2xl font-bold tracking-tight">VPS Monitor</h1>
            <p className="text-content-subtle text-sm mt-1">
              Connect to your Docker host
            </p>
          </div>

          <div className="grid grid-cols-2 gap-2 mb-4 p-1 bg-surface-background-subtle rounded-xl">
            <Button appearance="ghost"
              type="button"
              onClick={() => {
                setAppAuthMode("url");
                setError("");
              }}
              className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg text-sm font-medium transition-all ${
                appAuthMode === "url"
                  ? "bg-surface-canvas text-content-primary shadow-sm"
                  : "text-content-subtle hover:text-content-primary"
              }`}
            >
              <Link className="h-4 w-4" />
              URL Only
            </Button>
            <Button appearance="ghost"
              type="button"
              onClick={() => {
                setAppAuthMode("auth");
                setError("");
              }}
              className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg text-sm font-medium transition-all ${
                appAuthMode === "auth"
                  ? "bg-surface-canvas text-content-primary shadow-sm"
                  : "text-content-subtle hover:text-content-primary"
              }`}
            >
              <ShieldCheck className="h-4 w-4" />
              With Auth
            </Button>
          </div>

          <div className="grid grid-cols-3 gap-2 mb-6 p-1 bg-surface-background-subtle rounded-xl">
            {([
              ["direct", "Direct"],
              ["proxy-basic", "Proxy"],
              ["pangolin", "Pangolin"],
            ] as const).map(([value, label]) => (
              <Button appearance="ghost"
                key={value}
                type="button"
                onClick={() => handleModeChange(value)}
                className={`py-2.5 px-3 rounded-lg text-sm font-medium transition-all ${
                  connectionDraft.mode === value
                    ? "bg-surface-canvas text-content-primary shadow-sm"
                    : "text-content-subtle hover:text-content-primary"
                }`}
              >
                {label}
              </Button>
            ))}
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {connectionDraft.mode !== "direct" && (
              <p className="rounded-lg bg-surface-background-subtle p-3 text-sm text-content-primary">
                This connection lasts until you close or reload the app. Reconnect with your
                {connectionDraft.mode === "proxy-basic" ? " proxy credentials" : " Pangolin token"} each time.
                Background alert polling is available only in Direct mode.
              </p>
            )}
            <div className="space-y-2">
              <label htmlFor="server-url">{modeTitle}</label>
              <Input
                id="server-url"
                type="text"
                inputMode="url"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                placeholder={urlPlaceholder}
                value={connectionDraft.baseUrl}
                onChange={(event) => {
                  setError("");
                  setConnectionDraft((current) =>
                    updateDraft(current, "baseUrl", event.target.value),
                  );
                }}
                required
                className="h-11"
              />
              <p className="text-xs text-content-subtle">
                Enter a domain, IP, or <code>host:port</code>. Include{" "}
                <code>http://</code> or <code>https://</code> only if you want to
                force the scheme. Leave credentials, query parameters and fragments out of the URL.
              </p>
            </div>

            {connectionDraft.mode === "proxy-basic" && (
              <>
                <div className="space-y-2">
                  <label htmlFor="proxy-username">Proxy username</label>
                  <Input
                    id="proxy-username"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    autoComplete="username"
                    value={connectionDraft.proxyUsername}
                    onChange={(event) => {
                      setError("");
                      setConnectionDraft((current) =>
                        updateDraft(current, "proxyUsername", event.target.value),
                      );
                    }}
                    className="h-11"
                  />
                </div>

                <div className="space-y-2">
                  <label htmlFor="proxy-password">Proxy password</label>
                  <Input
                    id="proxy-password"
                    type="password"
                    autoComplete="current-password"
                    value={connectionDraft.proxyPassword}
                    onChange={(event) => {
                      setError("");
                      setConnectionDraft((current) =>
                        updateDraft(current, "proxyPassword", event.target.value),
                      );
                    }}
                    className="h-11"
                  />
                </div>
              </>
            )}

            {connectionDraft.mode === "pangolin" && (
              <div className="space-y-3 rounded-lg border border-surface-border bg-surface-background-subtle/40 px-3 py-3">
                <div className="space-y-2">
                  <label htmlFor="pangolin-token">Pangolin access token</label>
                  <Input
                    id="pangolin-token"
                    type="password"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    placeholder="tokenId.tokenSecret"
                    value={connectionDraft.pangolinToken}
                    onChange={(event) => {
                      setError("");
                      setConnectionDraft((current) =>
                        updateDraft(current, "pangolinToken", event.target.value),
                      );
                    }}
                    className="h-11"
                  />
                  <p className="text-xs text-content-subtle">
                    Use the format <code>tokenId.tokenSecret</code>.
                  </p>
                </div>

                <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-medium">Advanced token parameter</div>
                    <div className="text-xs text-content-subtle">
                      Default is <code>{DEFAULT_PANGOLIN_TOKEN_PARAM}</code> for
                      WebSocket URLs.
                    </div>
                  </div>
                  <Button
                    type="button"
                    appearance="ghost"
                    size="default"
                    onClick={() => setShowAdvancedTokenParam((open) => !open)}
                  >
                    {showAdvancedTokenParam ||
                    connectionDraft.pangolinTokenParam !== DEFAULT_PANGOLIN_TOKEN_PARAM
                      ? "Hide"
                      : "Show"}
                  </Button>
                </div>

                {(showAdvancedTokenParam ||
                  connectionDraft.pangolinTokenParam !== DEFAULT_PANGOLIN_TOKEN_PARAM) && (
                  <div className="space-y-2">
                    <label htmlFor="pangolin-token-param">Token query parameter</label>
                    <Input
                      id="pangolin-token-param"
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      value={connectionDraft.pangolinTokenParam}
                      onChange={(event) => {
                        setError("");
                        setConnectionDraft((current) =>
                          updateDraft(
                            current,
                            "pangolinTokenParam",
                            event.target.value,
                          ),
                        );
                      }}
                      className="h-11"
                    />
                  </div>
                )}
              </div>
            )}

            <div className="flex items-center justify-between rounded-lg border border-surface-border bg-surface-background-subtle/40 px-3 py-3">
              <div>
                <p className="text-sm font-medium">Insecure/LAN Mode</p>
                <p className="text-xs text-content-subtle">
                  Allow HTTP fallback for trusted LAN or non-TLS deployments.
                </p>
              </div>
              <Switch
                checked={connectionDraft.allowInsecure}
                onCheckedChange={(checked) => {
                  setError("");
                  setConnectionDraft((current) =>
                    updateDraft(current, "allowInsecure", checked),
                  );
                }}
              />
            </div>

            {appAuthMode === "auth" && (
              <>
                <div className="space-y-2">
                  <label htmlFor="username">Username</label>
                  <Input
                    id="username"
                    placeholder="admin"
                    value={username}
                    onChange={(event) => {
                      setError("");
                      setUsername(event.target.value);
                    }}
                    required
                    className="h-11"
                  />
                </div>

                <div className="space-y-2">
                  <label htmlFor="password">Password</label>
                  <div className="relative">
                    <Input
                      id="password"
                      type={showPassword ? "text" : "password"}
                      placeholder="••••••••"
                      value={password}
                      onChange={(event) => {
                        setError("");
                        setPassword(event.target.value);
                      }}
                      required
                      className="h-11 pr-10"
                    />
                    <IconButton
                      aria-label={showPassword ? "Hide password" : "Show password"}
                      type="button"
                      onClick={() => setShowPassword((visible) => !visible)}
                      className="absolute right-1 top-1/2 -translate-y-1/2 text-content-subtle hover:text-content-primary transition-colors"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </IconButton>
                  </div>
                </div>
              </>
            )}

            {appAuthMode === "url" && (
              <p className="text-xs text-content-subtle bg-surface-background-subtle rounded-lg px-3 py-2">
                Connects without backend login. Transport auth still applies for
                reverse proxies and Pangolin.
              </p>
            )}

            {error && (
              <div className="text-sm text-feedback-danger-foreground bg-feedback-danger-foreground/10 rounded-lg px-3 py-2">
                {error}
              </div>
            )}

            <Button type="submit" className="w-full h-11" disabled={loading || !canSubmit}>
              {loading ? "Connecting..." : "Connect"}
            </Button>
          </form>
        </div>
      </div>
    </div>
  );
};

export default Login;
