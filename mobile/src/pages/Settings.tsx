import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Save, Send, Settings2 } from "lucide-react";
import { toast } from "@/lib/notifications";

import { useScannerConfig, useTestScanNotification, useUpdateScannerConfig } from "@/features/scanner/hooks";
import type { ScannerConfig, SeverityLevel } from "@/features/scanner/types";
import { apiClient } from "@/lib/api-client";
import { Administration } from "@/components/Administration";
import { Button } from "@/design-system/components/Button";
import { Input } from "@/design-system/components/Input";

import { Select } from "@/design-system/components/Select";
import { Switch } from "@/design-system/components/Switch";

interface BaseSettingsResponse {
  readOnly: {
    value: boolean;
  };
  auth: {
    enabled: boolean;
  };
  bot: {
    enabled: boolean;
    mode: "polling" | "jwt-relay";
    telegramToken: string;
    allowedChatId: string;
    relayPath: string;
    relayUsesAuth: boolean;
    source?: string;
    discord?: {
      enabled: boolean;
      botToken: string;
      applicationId: string;
      guildId: string;
      allowedChannelId: string;
    };
  };
}

const severityOptions: SeverityLevel[] = [
  "Critical",
  "High",
  "Medium",
  "Low",
  "Negligible",
  "Unknown",
];

function configsMatch(a: ScannerConfig | null, b: ScannerConfig | null) {
  return JSON.stringify(a) === JSON.stringify(b);
}

const Settings = () => {
  const { data, isLoading, error } = useScannerConfig();
  const updateMutation = useUpdateScannerConfig();
  const testMutation = useTestScanNotification();
  const { data: baseSettings } = useQuery({
    queryKey: ["mobile-base-settings"],
    queryFn: () => apiClient<BaseSettingsResponse>("/api/v1/settings"),
    staleTime: 30_000,
  });
  const [draft, setDraft] = useState<ScannerConfig | null>(null);
  const [botEnabled, setBotEnabled] = useState(false);
  const [botMode, setBotMode] = useState<"polling" | "jwt-relay">("polling");
  const [telegramToken, setTelegramToken] = useState("");
  const [allowedChatId, setAllowedChatId] = useState("");
  const [discordEnabled, setDiscordEnabled] = useState(false);
  const [discordBotToken, setDiscordBotToken] = useState("");
  const [discordApplicationId, setDiscordApplicationId] = useState("");
  const [discordGuildId, setDiscordGuildId] = useState("");
  const [discordAllowedChannelId, setDiscordAllowedChannelId] = useState("");

  useEffect(() => {
    if (data) {
      setDraft(data);
    }
  }, [data]);

  useEffect(() => {
    if (baseSettings?.bot) {
      const discord = baseSettings.bot.discord ?? {
        enabled: false,
        botToken: "",
        applicationId: "",
        guildId: "",
        allowedChannelId: "",
      };
      setBotEnabled(baseSettings.bot.enabled);
      setBotMode(baseSettings.bot.mode);
      setTelegramToken(baseSettings.bot.telegramToken);
      setAllowedChatId(baseSettings.bot.allowedChatId);
      setDiscordEnabled(discord.enabled);
      setDiscordBotToken(discord.botToken);
      setDiscordApplicationId(discord.applicationId);
      setDiscordGuildId(discord.guildId);
      setDiscordAllowedChannelId(discord.allowedChannelId);
    }
  }, [baseSettings?.bot]);

  const readOnly = baseSettings?.readOnly.value ?? false;
  const hasChanges = useMemo(() => {
    if (!data || !draft) return false;
    return !configsMatch(data, draft);
  }, [data, draft]);

  const busy = readOnly || updateMutation.isPending || testMutation.isPending;
  const botBusy = readOnly;
  const botHasChanges =
    botEnabled !== (baseSettings?.bot.enabled ?? false) ||
    botMode !== (baseSettings?.bot.mode ?? "polling") ||
    telegramToken !== (baseSettings?.bot.telegramToken ?? "") ||
    allowedChatId !== (baseSettings?.bot.allowedChatId ?? "") ||
    discordEnabled !== (baseSettings?.bot.discord?.enabled ?? false) ||
    discordBotToken !== (baseSettings?.bot.discord?.botToken ?? "") ||
    discordApplicationId !== (baseSettings?.bot.discord?.applicationId ?? "") ||
    discordGuildId !== (baseSettings?.bot.discord?.guildId ?? "") ||
    discordAllowedChannelId !== (baseSettings?.bot.discord?.allowedChannelId ?? "");

  const saveConfig = async () => {
    if (!draft) return null;
    const updated = await updateMutation.mutateAsync(draft);
    toast.success("Scanner settings saved");
    setDraft(updated);
    return updated;
  };

  const handleSave = async () => {
    try {
      await saveConfig();
    } catch (err) {
      toast.error("Failed to save scanner settings", {
        description: err instanceof Error ? err.message : "Unknown error",
      });
    }
  };

  const handleTest = async () => {
    try {
      if (hasChanges) {
        await saveConfig();
      }
      await testMutation.mutateAsync();
      toast.success("Notification test sent");
    } catch (err) {
      toast.error("Failed to send notification", {
        description: err instanceof Error ? err.message : "Unknown error",
      });
    }
  };

  const handleSaveBot = async () => {
    try {
      await apiClient("/api/v1/settings/bot", {
        method: "PUT",
        body: JSON.stringify({
          enabled: botEnabled,
          mode: botMode,
          telegramToken,
          allowedChatId,
          discord: {
            enabled: discordEnabled,
            botToken: discordBotToken,
            applicationId: discordApplicationId,
            guildId: discordGuildId,
            allowedChannelId: discordAllowedChannelId,
          },
        }),
      });
      toast.success("Bot settings saved");
    } catch (err) {
      toast.error("Failed to save bot settings", {
        description: err instanceof Error ? err.message : "Unknown error",
      });
    }
  };

  const handleTestBot = async () => {
    try {
      const result = await apiClient<{ success: boolean; message: string }>("/api/v1/settings/test/bot", {
        method: "POST",
        body: JSON.stringify({
          telegramToken,
          allowedChatId,
        }),
      });
      toast[result.success ? "success" : "error"](result.message);
    } catch (err) {
      toast.error("Failed to test bot", {
        description: err instanceof Error ? err.message : "Unknown error",
      });
    }
  };

  const handleTestDiscordBot = async () => {
    try {
      const result = await apiClient<{ success: boolean; message: string }>("/api/v1/settings/test/discord-bot", {
        method: "POST",
        body: JSON.stringify({
          botToken: discordBotToken,
          allowedChannelId: discordAllowedChannelId,
        }),
      });
      toast[result.success ? "success" : "error"](result.message);
    } catch (err) {
      toast.error("Failed to test Discord bot", {
        description: err instanceof Error ? err.message : "Unknown error",
      });
    }
  };

  if (isLoading || (data && !draft)) {
    return (
      <div className="flex items-center justify-center py-20">
        <Settings2 className="h-6 w-6 animate-spin text-action-primary-background" />
      </div>
    );
  }

  if (error || !draft) {
    return (
      <div className="pt-4 px-4 max-w-2xl mx-auto">
        <div className="rounded-xl bg-feedback-danger-foreground/10 px-4 py-4 text-sm text-feedback-danger-foreground">
          <p className="font-medium">Failed to load scanner settings</p>
          <p className="mt-1 text-xs">{error instanceof Error ? error.message : "Unknown error"}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="pt-4 px-4 max-w-2xl mx-auto space-y-4">
      <div>
        <h1 className="text-xl font-bold">Settings</h1>
        <p className="mt-1 text-sm text-content-subtle">
          Manage hosts, access, storage, notifications and scans.
        </p>
      </div>

      {baseSettings && <Administration readOnly={readOnly} />}
      {readOnly && (
        <div className="rounded-xl bg-feedback-warning-foreground/10 px-3 py-2 text-xs text-feedback-warning-foreground">
          Server is in read-only mode. Settings are view-only.
        </div>
      )}

      <div className="glass-panel rounded-xl p-4 space-y-4">
        <div>
          <h2 className="font-semibold text-sm">Telegram bot</h2>
          <p className="mt-1 text-xs text-content-subtle">Configure `/help`, `/status`, and `/critical` commands.</p>
        </div>
        <div className="rounded-xl border border-surface-border/60 p-3 flex items-center justify-between gap-3">
          <div>
            <p className="text-sm font-medium">Bot enabled</p>
            <p className="text-xs text-content-subtle">Only the configured chat receives replies.</p>
          </div>
          <Switch checked={botEnabled} disabled={botBusy} onCheckedChange={setBotEnabled} />
        </div>
        <div className="space-y-2">
          <label htmlFor="mobile-bot-mode">Mode</label>
          <Select value={botMode} onValueChange={(value) => setBotMode(value as "polling" | "jwt-relay")} disabled={botBusy} aria-label="bot mode" size="large">
              <Select.Item value="polling">Polling</Select.Item>
              <Select.Item value="jwt-relay" disabled={!baseSettings?.auth.enabled}>JWT Relay</Select.Item>

          </Select>
        </div>
        <div className="space-y-2">
          <label htmlFor="mobile-bot-token">Telegram token</label>
          <Input id="mobile-bot-token" type="password" value={telegramToken} disabled={botBusy} onChange={(e) => setTelegramToken(e.target.value)} />
        </div>
        <div className="space-y-2">
          <label htmlFor="mobile-bot-chat-id">Allowed chat ID</label>
          <Input id="mobile-bot-chat-id" value={allowedChatId} disabled={botBusy} onChange={(e) => setAllowedChatId(e.target.value)} />
        </div>
        {botMode === "jwt-relay" && (
          <div className="rounded-xl border border-surface-border/60 p-3 text-xs text-content-subtle">
            <p>Relay path: <span className="font-mono">{baseSettings?.bot.relayPath || "/api/v1/bot/relay/command"}</span></p>
            <p className="mt-1">Protected by existing auth: {baseSettings?.bot.relayUsesAuth ? "yes" : "no"}</p>
            {!baseSettings?.auth.enabled && (
              <p className="mt-2 text-feedback-danger-foreground">Enable dashboard auth before using JWT relay mode.</p>
            )}
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          <Button appearance="secondary" className="gap-1.5" onClick={() => void handleTestBot()} disabled={botBusy}>
            <Send className="h-3.5 w-3.5" />
            Test bot
          </Button>
          <Button className="gap-1.5" onClick={() => void handleSaveBot()} disabled={botBusy || !botHasChanges}>
            <Save className="h-3.5 w-3.5" />
            Save bot settings
          </Button>
        </div>
      </div>

      <div className="glass-panel rounded-xl p-4 space-y-4">
        <div>
          <h2 className="font-semibold text-sm">Discord bot</h2>
          <p className="mt-1 text-xs text-content-subtle">Configure slash commands for `/help`, `/status`, and `/critical`.</p>
        </div>
        <div className="rounded-xl border border-surface-border/60 p-3 flex items-center justify-between gap-3">
          <div>
            <p className="text-sm font-medium">Discord enabled</p>
            <p className="text-xs text-content-subtle">Only the configured channel receives command replies.</p>
          </div>
          <Switch checked={discordEnabled} disabled={botBusy} onCheckedChange={setDiscordEnabled} />
        </div>
        <div className="space-y-2">
          <label htmlFor="mobile-discord-bot-token">Bot token</label>
          <Input id="mobile-discord-bot-token" type="password" value={discordBotToken} disabled={botBusy} onChange={(e) => setDiscordBotToken(e.target.value)} />
        </div>
        <div className="space-y-2">
          <label htmlFor="mobile-discord-application-id">Application ID</label>
          <Input id="mobile-discord-application-id" value={discordApplicationId} disabled={botBusy} onChange={(e) => setDiscordApplicationId(e.target.value)} />
        </div>
        <div className="space-y-2">
          <label htmlFor="mobile-discord-guild-id">Guild ID</label>
          <Input id="mobile-discord-guild-id" value={discordGuildId} disabled={botBusy} onChange={(e) => setDiscordGuildId(e.target.value)} placeholder="Optional" />
        </div>
        <div className="space-y-2">
          <label htmlFor="mobile-discord-channel-id">Allowed channel ID</label>
          <Input id="mobile-discord-channel-id" value={discordAllowedChannelId} disabled={botBusy} onChange={(e) => setDiscordAllowedChannelId(e.target.value)} />
        </div>
        <div className="rounded-xl border border-surface-border/60 p-3 text-xs text-content-subtle">
          Slash command responses are ephemeral. Set a guild ID for server-scoped command registration.
        </div>
        <div className="flex flex-wrap gap-2">
          <Button appearance="secondary" className="gap-1.5" onClick={() => void handleTestDiscordBot()} disabled={botBusy}>
            <Send className="h-3.5 w-3.5" />
            Test Discord
          </Button>
          <Button className="gap-1.5" onClick={() => void handleSaveBot()} disabled={botBusy || !botHasChanges}>
            <Save className="h-3.5 w-3.5" />
            Save bot settings
          </Button>
        </div>
      </div>

      <div className="glass-panel rounded-xl p-4 space-y-4">
        <div>
          <h2 className="font-semibold text-sm">Scanner images</h2>
          <p className="mt-1 text-xs text-content-subtle">These container images are used when scans run on Docker hosts.</p>
        </div>
        <div className="space-y-3">
          <div className="space-y-2">
            <label htmlFor="mobile-grype-image">Grype image</label>
            <Input id="mobile-grype-image" value={draft.grypeImage} disabled={busy} onChange={(e) => setDraft({ ...draft, grypeImage: e.target.value })} />
          </div>
          <div className="space-y-2">
            <label htmlFor="mobile-trivy-image">Trivy image</label>
            <Input id="mobile-trivy-image" value={draft.trivyImage} disabled={busy} onChange={(e) => setDraft({ ...draft, trivyImage: e.target.value })} />
          </div>
          <div className="space-y-2">
            <label htmlFor="mobile-syft-image">Syft image</label>
            <Input id="mobile-syft-image" value={draft.syftImage} disabled={busy} onChange={(e) => setDraft({ ...draft, syftImage: e.target.value })} />
          </div>
          <div className="space-y-2">
            <label htmlFor="mobile-default-scanner">Default scanner</label>
            <Select value={draft.defaultScanner} onValueChange={(value) => setDraft({ ...draft, defaultScanner: value as ScannerConfig["defaultScanner"] })} disabled={busy} aria-label="default scanner" size="large">
                <Select.Item value="grype">Grype</Select.Item>
                <Select.Item value="trivy">Trivy</Select.Item>

            </Select>
          </div>
          <div className="space-y-2">
            <label htmlFor="mobile-grype-args">Grype args</label>
            <Input id="mobile-grype-args" value={draft.grypeArgs} disabled={busy} onChange={(e) => setDraft({ ...draft, grypeArgs: e.target.value })} />
          </div>
          <div className="space-y-2">
            <label htmlFor="mobile-trivy-args">Trivy args</label>
            <Input id="mobile-trivy-args" value={draft.trivyArgs} disabled={busy} onChange={(e) => setDraft({ ...draft, trivyArgs: e.target.value })} />
          </div>
        </div>
      </div>

      <div className="glass-panel rounded-xl p-4 space-y-4">
        <div>
          <h2 className="font-semibold text-sm">Notifications</h2>
          <p className="mt-1 text-xs text-content-subtle">Notifications are sent after single scans or bulk scans finish.</p>
        </div>

        <div className="space-y-3">
          <div className="space-y-2">
            <label htmlFor="mobile-discord-webhook">Discord webhook URL</label>
            <Input
              id="mobile-discord-webhook"
              value={draft.notifications.discordWebhookURL ?? ""}
              disabled={busy}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  notifications: { ...draft.notifications, discordWebhookURL: e.target.value },
                })
              }
            />
          </div>
          <div className="space-y-2">
            <label htmlFor="mobile-slack-webhook">Slack webhook URL</label>
            <Input
              id="mobile-slack-webhook"
              value={draft.notifications.slackWebhookURL ?? ""}
              disabled={busy}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  notifications: { ...draft.notifications, slackWebhookURL: e.target.value },
                })
              }
            />
          </div>
          <div className="space-y-2">
            <label htmlFor="mobile-min-severity">Minimum severity</label>
            <Select
              value={draft.notifications.minSeverity || "High"}
              onValueChange={(value) =>
                setDraft({
                  ...draft,
                  notifications: { ...draft.notifications, minSeverity: value as SeverityLevel },
                })
              }
              disabled={busy}
             aria-label="min severity" size="large">
                {severityOptions.map((severity) => (
                  <Select.Item key={severity} value={severity}>
                    {severity}
                  </Select.Item>
                ))}

            </Select>
          </div>
          <div className="rounded-xl border border-surface-border/60 p-3 flex items-center justify-between gap-3">
            <div>
              <p className="text-sm font-medium">Notify on scan complete</p>
              <p className="text-xs text-content-subtle">Single image scan notifications</p>
            </div>
            <Switch
              checked={draft.notifications.onScanComplete}
              disabled={busy}
              onCheckedChange={(value) =>
                setDraft({
                  ...draft,
                  notifications: { ...draft.notifications, onScanComplete: value },
                })
              }
            />
          </div>
          <div className="rounded-xl border border-surface-border/60 p-3 flex items-center justify-between gap-3">
            <div>
              <p className="text-sm font-medium">Notify on bulk complete</p>
              <p className="text-xs text-content-subtle">Bulk scan completion notifications</p>
            </div>
            <Switch
              checked={draft.notifications.onBulkComplete}
              disabled={busy}
              onCheckedChange={(value) =>
                setDraft({
                  ...draft,
                  notifications: { ...draft.notifications, onBulkComplete: value },
                })
              }
            />
          </div>
        </div>
      </div>

      <div className="glass-panel rounded-xl p-4 space-y-4">
        <div>
          <h2 className="font-semibold text-sm">Resource limits</h2>
          <p className="mt-1 text-xs text-content-subtle">
            Tune timeouts and resource ceilings for spawned scanner containers. Increase these for very
            large images or slow networks.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-2">
            <label htmlFor="mobile-scan-timeout">Scan timeout (min)</label>
            <Input
              id="mobile-scan-timeout"
              type="number"
              min={1}
              value={draft.scanTimeoutMinutes ?? 20}
              disabled={busy}
              onChange={(e) => setDraft({ ...draft, scanTimeoutMinutes: Number(e.target.value) || 0 })}
            />
            <p className="text-[10px] text-content-subtle">Per single image. Default 20.</p>
          </div>
          <div className="space-y-2">
            <label htmlFor="mobile-bulk-timeout">Bulk timeout (min)</label>
            <Input
              id="mobile-bulk-timeout"
              type="number"
              min={1}
              value={draft.bulkTimeoutMinutes ?? 120}
              disabled={busy}
              onChange={(e) => setDraft({ ...draft, bulkTimeoutMinutes: Number(e.target.value) || 0 })}
            />
            <p className="text-[10px] text-content-subtle">Whole-host scans. Default 120.</p>
          </div>
          <div className="space-y-2">
            <label htmlFor="mobile-scanner-memory">Memory (MB)</label>
            <Input
              id="mobile-scanner-memory"
              type="number"
              min={128}
              value={draft.scannerMemoryMB ?? 2048}
              disabled={busy}
              onChange={(e) => setDraft({ ...draft, scannerMemoryMB: Number(e.target.value) || 0 })}
            />
            <p className="text-[10px] text-content-subtle">Per container. Default 2048.</p>
          </div>
          <div className="space-y-2">
            <label htmlFor="mobile-scanner-pids">PID limit</label>
            <Input
              id="mobile-scanner-pids"
              type="number"
              min={32}
              value={draft.scannerPidsLimit ?? 512}
              disabled={busy}
              onChange={(e) => setDraft({ ...draft, scannerPidsLimit: Number(e.target.value) || 0 })}
            />
            <p className="text-[10px] text-content-subtle">Max processes. Default 512.</p>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap gap-2 pb-6">
        <Button appearance="secondary" className="gap-1.5" onClick={handleTest} disabled={busy}>
          <Send className="h-3.5 w-3.5" />
          {testMutation.isPending ? "Testing..." : "Test notification"}
        </Button>
        <Button className="gap-1.5" onClick={handleSave} disabled={busy || !hasChanges}>
          <Save className="h-3.5 w-3.5" />
          {updateMutation.isPending ? "Saving..." : "Save scanner settings"}
        </Button>
      </div>
    </div>
  );
};

export default Settings;
