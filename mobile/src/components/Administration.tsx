import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/design-system/components/Button";
import { Card } from "@/design-system/components/Card";
import { Input } from "@/design-system/components/Input";
import { Select } from "@/design-system/components/Select";
import { Switch } from "@/design-system/components/Switch";
import { TextArea } from "@/design-system/components/TextArea";
import ConfirmDialog from "@/components/ConfirmDialog";
import { apiClient, buildApiUrl, buildAuthHeaders } from "@/lib/api-client";
import { toast } from "@/lib/notifications";

const root = "/api/v1/settings";
type Request = { path: string; method: "POST" | "PUT" | "DELETE"; body?: object; file?: File; passphrase?: string };
interface Host {
  source?: string;
  name?: string;
  host?: string;
  hostName?: string;
  apiURL?: string;
  apiToken?: string;
  serverId?: string;
}
interface Hosts { hosts: Host[]; revision: string }
interface OIDC {
  enabled: boolean;
  issuer: string;
  clientId: string;
  clientSecret: string;
  redirectUrl: string;
  groupsClaim: string;
  adminGroups: string[];
  readGroups: string[];
  defaultRole: string;
}
interface Settings {
  dockerHosts: Hosts;
  coolifyHosts: Hosts;
  dokployHosts: Hosts;
  auth: { enabled: boolean; adminUsername?: string; source: string; oidc: OIDC };
  logStore: { enabled: boolean; perContainerMB: number; totalMB: number; removedDays: number };
}
interface Preview { manifest: { files: { name: string; size: number }[] }; warnings: string[] }
interface BackupStatus {
  running: boolean;
  backups: { name: string; encrypted: boolean; sizeBytes: number }[];
  schedule: { intervalHours: number; keep: number; includeLogs: boolean; includeSecrets: boolean };
  last?: { error?: string };
  pendingRestore?: Preview;
}
interface Redaction {
  enabled: boolean;
  builtins: string[];
  rules: { name: string; pattern: string; enabled: boolean }[];
  catalog: { id: string; name: string; description: string }[];
}
const sections = ["Hosts", "Access", "Storage", "Redaction", "Backups", "Audit"] as const;
type Section = typeof sections[number];
type Send = (request: Request) => void;
type Save = { send: Send; readOnly: boolean; busy: boolean };

function HostsEditor({ settings, send, readOnly, busy }: Save & { settings: Settings }) {
  const [kind, setKind] = useState("docker");
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [token, setToken] = useState("");
  const [serverId, setServerId] = useState("");
  const [current, setCurrent] = useState<Host>();
  const group = kind === "docker" ? settings.dockerHosts : kind === "coolify" ? settings.coolifyHosts : settings.dokployHosts;
  const path = `/${kind}-hosts`;
  const reset = () => {
    setName(""); setUrl(""); setToken(""); setServerId(""); setCurrent(undefined);
  };
  const save = (hosts: Host[]) => send({ path, method: "PUT", body: {
    hosts: hosts.filter(h => h.source !== "env"), revision: group.revision,
  }});
  const entry = kind === "docker" ? { name, host: url } : {
    hostName: name, apiURL: url, apiToken: token, ...(kind === "dokploy" ? { serverId } : {}),
  };
  return <>
    <Select aria-label="Host type" value={kind} onValueChange={v => {
      if (typeof v === "string") { setKind(v); reset(); }
    }}>
      {["docker", "coolify", "dokploy"].map(v => <Select.Item key={v} value={v}>{v}</Select.Item>)}
    </Select>
    {group.hosts.map(h => <Card key={h.name ?? h.hostName} className="space-y-2">
      <h3>{h.name ?? h.hostName}</h3><p className="break-all">{h.host ?? h.apiURL}</p>
      {kind !== "docker" && !readOnly && (
        <Button appearance="secondary" disabled={busy || current === h} onClick={() => send({
          path: `/test/${kind}-host`, method: "POST",
          body: { hostName: h.hostName, apiURL: h.apiURL, serverId: h.serverId },
        })}>Test saved connection</Button>
      )}
      {h.source === "env" ? <p>Configured by the server</p> : !readOnly && <>
        <Button appearance="secondary" disabled={busy} onClick={() => {
          setCurrent(h); setName(h.name ?? h.hostName ?? ""); setUrl(h.host ?? h.apiURL ?? "");
          setToken(h.apiToken ?? ""); setServerId(h.serverId ?? "");
        }}>Edit</Button>
        <Button appearance="secondary" disabled={busy} onClick={() => save(group.hosts.filter(v => v !== h))}>Remove</Button>
      </>}
    </Card>)}
    {!readOnly && <>
      <label>Host name<Input value={name} onChange={e => setName(e.target.value)} /></label>
      <label>Address<Input value={url} onChange={e => setUrl(e.target.value)} /></label>
      {kind !== "docker" && <label>API token<Input type="password" value={token} onChange={e => setToken(e.target.value)} /></label>}
      {kind !== "docker" && <p className="text-sm text-content-subtle">Save the host before testing its connection.</p>}
      {kind === "dokploy" && <label>Server ID<Input value={serverId} onChange={e => setServerId(e.target.value)} /></label>}
      <div className="flex flex-wrap gap-2">
        <Button disabled={busy || !name || !url} onClick={() => save([...group.hosts.filter(h => h !== current), entry])}>Save host</Button>
        {kind === "docker" && <Button appearance="secondary" disabled={busy || !url} onClick={() => send({ path: "/test/docker-host", method: "POST", body: entry })}>Test</Button>}
        <Button appearance="ghost" onClick={reset}>Reset</Button>
      </div>
    </>}
  </>;
}

function Access({ settings, send, busy, readOnly }: Save & { settings: Settings }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState("read");
  const [edit, setEdit] = useState(false);
  const [tokenName, setTokenName] = useState("");
  const [scope, setScope] = useState("read");
  const [oidc, setOIDC] = useState(settings.auth.oidc);
  const users = useQuery({ queryKey: ["admin", "users"], queryFn: () =>
    apiClient<{ users: { username: string; role: string; source: string }[] }>(root + "/users") });
  const tokens = useQuery({ queryKey: ["admin", "tokens"], queryFn: () =>
    apiClient<{ tokens: { name: string; prefix: string; scope: string }[] }>(root + "/api-tokens") });
  const roles = ["read", "admin"];
  return <>
    <h3 className="font-semibold">Authentication</h3>
    <p>{settings.auth.enabled ? "Enabled" : "Disabled"}</p>
    {users.data?.users.map(u => <div key={u.username} className="flex flex-wrap items-center gap-2">
      <span>{u.username} · {u.role}</span>
      {!readOnly && u.source !== "env" && <>
        <Button appearance="secondary" onClick={() => { setUsername(u.username); setPassword(""); setRole(u.role); setEdit(true); }}>Edit</Button>
        <Button appearance="secondary" onClick={() => send({ path: "/users/" + encodeURIComponent(u.username), method: "DELETE" })}>Delete</Button>
      </>}
    </div>)}
    {!readOnly && <>
      <label>Username<Input value={username} readOnly={edit} onChange={e => setUsername(e.target.value)} /></label>
      <label>Password<Input type="password" value={password} onChange={e => setPassword(e.target.value)} /></label>
      <Select value={role} aria-label="User role" onValueChange={v => { if (typeof v === "string") setRole(v); }}>
        {roles.map(r => <Select.Item key={r} value={r}>{r}</Select.Item>)}
      </Select>
      {settings.auth.enabled ? <Button disabled={busy || !username} onClick={() => send({
        path: edit ? "/users/" + encodeURIComponent(username) : "/users", method: edit ? "PUT" : "POST",
        body: { username, password, role },
      })}>{edit ? "Update user" : "Add user"}</Button> :
        <Button disabled={busy || !username || !password} onClick={() => send({
          path: "/auth", method: "PUT", body: { enabled: true, adminUsername: username, newPassword: password },
        })}>Enable authentication</Button>}
      {edit && <Button appearance="secondary" onClick={() => { setUsername(""); setPassword(""); setEdit(false); }}>Cancel</Button>}
      {settings.auth.enabled && settings.auth.source !== "env" && <Button appearance="secondary" onClick={() =>
        send({ path: "/auth", method: "PUT", body: { enabled: false } })}>Disable authentication</Button>}
    </>}
    <h3 className="font-semibold">API tokens</h3>
    {tokens.data?.tokens.map(t => <div className="flex flex-wrap gap-2" key={t.prefix}>
      <span>{t.name} · {t.scope} · {t.prefix}</span>
      {!readOnly && <Button appearance="secondary" onClick={() => send({ method: "DELETE", path: "/api-tokens/" + encodeURIComponent(t.prefix) })}>Revoke</Button>}
    </div>)}
    {!readOnly && <>
      <label>Token name<Input value={tokenName} onChange={e => setTokenName(e.target.value)} /></label>
      <Select aria-label="Token scope" value={scope} onValueChange={v => { if (typeof v === "string") setScope(v); }}>
        {roles.map(r => <Select.Item key={r} value={r}>{r}</Select.Item>)}
      </Select>
      <Button disabled={!tokenName || busy} onClick={() => send({ method: "POST", path: "/api-tokens", body: { name: tokenName, scope } })}>Create token</Button>
      <h3 className="font-semibold">OpenID Connect</h3>
      <Switch label="Enable OIDC" checked={oidc.enabled} onCheckedChange={enabled => setOIDC({ ...oidc, enabled })} />
      {(["issuer","clientId","clientSecret","redirectUrl","groupsClaim"] as const).map(field =>
        <label key={field}>{field}<Input type={field === "clientSecret" ? "password" : "text"} value={oidc[field] ?? ""}
          onChange={e => setOIDC({ ...oidc, [field]: e.target.value })} /></label>)}
      {(["adminGroups","readGroups"] as const).map(field => <label key={field}>{field} (comma separated)
        <Input defaultValue={oidc[field]?.join(", ")} onChange={e => setOIDC({ ...oidc, [field]: e.target.value.split(",").map(v => v.trim()).filter(Boolean) })} />
      </label>)}
      <Button disabled={busy} onClick={() => send({ method: "PUT", path: "/oidc", body: oidc })}>Save OIDC</Button>
    </>}
  </>;
}

function Storage({ settings, readOnly, busy, send }: Save & { settings: Settings }) {
  const [store, setStore] = useState(settings.logStore);
  return <>
    <Switch label="Read-only mode" checked={readOnly} disabled={busy} onCheckedChange={value => send({ path: "/read-only", method: "PUT", body: { value } })} />
    <Switch label="Store logs" checked={store.enabled} disabled={readOnly} onCheckedChange={enabled => setStore({ ...store, enabled })} />
    {(["perContainerMB","totalMB","removedDays"] as const).map((field, i) => <label key={field}>
      {["MiB per container","Total MiB","Days to keep removed containers"][i]}
      <Input type="number" min="0" disabled={readOnly} value={String(store[field])} onChange={e => setStore({ ...store, [field]: Number(e.target.value) })} />
    </label>)}
    {!readOnly && <Button disabled={busy} onClick={() => send({ path: "/log-storage", method: "PUT", body: store })}>Save storage settings</Button>}
  </>;
}

function RedactionEditor({ readOnly, send, busy }: Save) {
  const [draft, setDraft] = useState<Redaction>();
  const [sample, setSample] = useState("");
  const [output, setOutput] = useState("");
  const [pattern, setPattern] = useState("");
  const [name, setName] = useState("");
  const query = useQuery({ queryKey: ["admin", "redaction"], queryFn: () => apiClient<Redaction>(root + "/redaction") });
  const config = draft ?? query.data;
  const preview = useMutation({
    mutationFn: () => apiClient<{ output: string }>(root + "/redaction/preview", {
      method: "POST", body: JSON.stringify({ config, sample }),
    }),
    onSuccess: result => setOutput(result.output),
    onError: error => toast.error(error.message),
  });
  if (!config) return <p>{query.error?.message ?? "Loading rules…"}</p>;
  return <>
    <Switch label="Redact logs" checked={config.enabled} disabled={readOnly} onCheckedChange={enabled => setDraft({ ...config, enabled })} />
    {config.catalog?.map(item => <Switch key={item.id} label={item.name || item.id}
      checked={config.builtins.includes(item.id)} disabled={readOnly}
      onCheckedChange={on => setDraft({ ...config, builtins: on ? [...config.builtins, item.id] : config.builtins.filter(v => v !== item.id) })} />)}
    {config.rules.map((rule, i) => <div className="space-y-2" key={i}>
      <Switch label={rule.name} disabled={readOnly} checked={rule.enabled} onCheckedChange={enabled =>
        setDraft({ ...config, rules: config.rules.map((v,j) => i === j ? { ...v, enabled } : v) })} />
      <p className="break-all">{rule.pattern}</p>
      {!readOnly && <Button appearance="secondary" onClick={() => setDraft({ ...config, rules: config.rules.filter((_,j) => i !== j) })}>Remove</Button>}
    </div>)}
    {!readOnly && <>
      <label>Rule name<Input value={name} onChange={e => setName(e.target.value)} /></label>
      <label>Pattern<Input value={pattern} onChange={e => setPattern(e.target.value)} /></label>
      <Button appearance="secondary" disabled={!name || !pattern} onClick={() => {
        setDraft({ ...config, rules: [...config.rules, { name, pattern, enabled: true }] });
        setName(""); setPattern("");
      }}>Add rule</Button>
      <Button disabled={busy} onClick={() => send({ path: "/redaction", method: "PUT", body: config })}>Save rules</Button>
    </>}
    <TextArea aria-label="Sample" value={sample} onValueChange={setSample} />
    <Button appearance="secondary" onClick={() => preview.mutate()}>Preview redaction</Button>
    <pre className="whitespace-pre-wrap break-all">{output}</pre>
  </>;
}

function BackupEditor({ readOnly, busy, send, preview }: Save & { preview?: Preview }) {
  const [passphrase, setPassphrase] = useState("");
  const [secrets, setSecrets] = useState(false);
  const [logs, setLogs] = useState(true);
  const [hours, setHours] = useState("");
  const [keep, setKeep] = useState("");
  const [file, setFile] = useState<File>();
  const query = useQuery({
    queryKey: ["admin", "backups"], queryFn: () => apiClient<BackupStatus>(root + "/backups"),
    refetchInterval: 5000,
  });
  const status = query.data;
  const download = async (name: string) => {
    try {
      const res = await fetch(buildApiUrl(root + "/backups/" + encodeURIComponent(name)), { headers: buildAuthHeaders() });
      if (!res.ok) throw new Error("Backup download failed");
      const url = URL.createObjectURL(await res.blob());
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = name;
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    } catch (e) { toast.error(e instanceof Error ? e.message : "Download failed"); }
  };
  if (!status) return <p>{query.error?.message ?? "Loading backups…"}</p>;
  return <>
    {status.last?.error && <p role="alert">{status.last.error}</p>}
    {status.running && <p role="status">Creating backup…</p>}
    {!readOnly && <>
      <Switch label="Include logs" checked={logs} onCheckedChange={setLogs} />
      <Switch label="Include credentials" checked={secrets} onCheckedChange={setSecrets} />
      <label>Passphrase<Input type="password" value={passphrase} onChange={e => setPassphrase(e.target.value)} /></label>
      <Button disabled={busy || status.running || (secrets && passphrase.length < 8)} onClick={() => send({
        path: "/backups", method: "POST", body: { includeLogs: logs, includeSecrets: secrets, passphrase },
      })}>Create backup</Button>
      <label>Schedule in hours (zero disables)<Input type="number" min="0" value={hours || String(status.schedule.intervalHours)} onChange={e => setHours(e.target.value)} /></label>
      <label>Backups to keep<Input type="number" min="1" value={keep || String(status.schedule.keep)} onChange={e => setKeep(e.target.value)} /></label>
      <Button disabled={busy} onClick={() => send({ path: "/backups/schedule", method: "PUT", body: {
        ...status.schedule, intervalHours: Number(hours || status.schedule.intervalHours), keep: Number(keep || status.schedule.keep),
        includeLogs: logs, includeSecrets: secrets,
      } })}>Save schedule</Button>
      <label>Backup file<Input type="file" onChange={e => setFile(e.target.files?.[0])} /></label>
      <Button disabled={!file || busy} onClick={() => send({ path: "/backups/restore", method: "POST", file, passphrase })}>Check uploaded backup</Button>
    </>}
    {status.backups?.map(item => {
      const path = "/backups/" + encodeURIComponent(item.name);
      return <Card className="space-y-2 break-all" key={item.name}>
        <p>{item.name} · {item.encrypted ? "Encrypted" : "Unencrypted"}</p>
        <Button appearance="secondary" onClick={() => void download(item.name)}>Download</Button>
        {!readOnly && <>
          <Button disabled={busy} onClick={() => send({ path: path + "/restore", method: "POST", passphrase })}>Check restore</Button>
          <Button appearance="secondary" disabled={busy} onClick={() => send({ path, method: "DELETE" })}>Delete</Button>
        </>}
      </Card>;
    })}
    {(preview || status.pendingRestore) && <Card className="space-y-2">
      <h3>Restore preview</h3>
      {(preview ?? status.pendingRestore)?.manifest.files.map(f => <p key={f.name}>{f.name} · {f.size} bytes</p>)}
      {(preview ?? status.pendingRestore)?.warnings?.map(w => <p key={w}>{w}</p>)}
      {!readOnly && <>
        {preview && <Button disabled={busy} onClick={() => send({ path: "/backups/restore/confirm", method: "POST" })}>Restore on next restart</Button>}
        <Button appearance="secondary" disabled={busy} onClick={() => send({ path: "/backups/restore", method: "DELETE" })}>Cancel restore</Button>
      </>}
    </Card>}
  </>;
}

function AuditLog() {
  const [offset, setOffset] = useState(0);
  const [actor, setActor] = useState("");
  const [host, setHost] = useState("");
  const query = useQuery({
    queryKey: ["admin", "audit", offset, actor, host],
    queryFn: () => apiClient<{ entries: { actor: string; action: string; time: string; status: number; host: string; target: string }[]; total: number }>(
      root + "/audit?" + new URLSearchParams({ limit: "25", offset: String(offset), actor, host })),
  });
  return <>
    <Input aria-label="Actor" placeholder="Actor" value={actor} onChange={e => { setActor(e.target.value); setOffset(0); }} />
    <Input aria-label="Host" placeholder="Host" value={host} onChange={e => { setHost(e.target.value); setOffset(0); }} />
    {query.error && <p role="alert">{query.error.message}</p>}
    {query.data?.entries?.map((entry, index) => <Card key={index} className="break-all">
      <p>{entry.action} · {entry.status}</p><p>{entry.actor} · {entry.host} · {entry.target}</p>
      <time>{new Date(entry.time).toLocaleString()}</time>
    </Card>)}
    <Button disabled={!offset} onClick={() => setOffset(offset - 25)}>Previous</Button>
    <Button disabled={offset + 25 >= (query.data?.total ?? 0)} onClick={() => setOffset(offset + 25)}>Next</Button>
  </>;
}

export function Administration({ readOnly }: { readOnly: boolean }) {
  const qc = useQueryClient();
  const [section, setSection] = useState<Section>();
  const [pending, setPending] = useState<Request>();
  const [token, setToken] = useState("");
  const [preview, setPreview] = useState<Preview>();
  const [revision, setRevision] = useState(0);
  const settings = useQuery({ queryKey: ["mobile-base-settings"], queryFn: () => apiClient<Settings>(root) });
  const change = useMutation({
    gcTime: 0,
    mutationFn: ({ path, method, body, file, passphrase }: Request) => apiClient<{ message?: string; success?: boolean; token?: string; manifest?: Preview["manifest"]; warnings?: string[] }>(
      root + path, { method, body: file ?? (body && JSON.stringify(body)), timeout: file ? 300000 : 30000,
        headers: passphrase ? { "X-Backup-Passphrase": passphrase } : undefined }),
    onSuccess: (result, request) => {
      if (result.success === false) { toast.error(result.message ?? "Connection failed"); return; }
      if (result.token) setToken(result.token);
      if (result.manifest) setPreview({ manifest: result.manifest, warnings: result.warnings ?? [] });
      else if (request.path.includes("/restore")) setPreview(undefined);
      toast.success(result.message || "Updated");
      void qc.invalidateQueries({ queryKey: ["mobile-base-settings"] });
      void qc.invalidateQueries({ queryKey: ["admin"] });
      void qc.invalidateQueries({ queryKey: ["containers"] });
      if (!request.path.startsWith("/test/") && !request.path.startsWith("/backups")) setRevision(v => v + 1);
    },
    onError: error => toast.error(error.message),
  });
  const send = (request: Request) => {
    if (readOnly && request.path !== "/read-only") return;
    if (request.path.endsWith("/restore")) setPreview(undefined);
    if (request.method === "DELETE" || request.path === "/auth" || request.path === "/read-only" ||
      request.path === "/backups/restore/confirm" || request.path.endsWith("-hosts")) setPending(request);
    else change.mutate(request);
  };
  const props = { send, readOnly, busy: change.isPending };
  return <Card className="space-y-3">
    <Select aria-label="Administration" placeholder="Administration" value={section ?? ""} onValueChange={v => {
      if (sections.includes(v as Section)) { setSection(v as Section); setToken(""); setPreview(undefined); }
    }}>
      {sections.map(v => <Select.Item key={v} value={v}>{v}</Select.Item>)}
    </Select>
    {settings.isLoading && <p role="status">Loading administration settings…</p>}
    {settings.error && <p role="alert">{settings.error.message}</p>}
    {settings.data && <>
      {section === "Hosts" && <HostsEditor key={revision} settings={settings.data} {...props} />}
      {section === "Access" && <Access key={revision} settings={settings.data} {...props} />}
      {section === "Storage" && <Storage key={revision} settings={settings.data} {...props} />}
      {section === "Redaction" && <RedactionEditor key={revision} {...props} />}
      {section === "Backups" && <BackupEditor {...props} preview={preview} />}
      {section === "Audit" && <AuditLog />}
    </>}
    {token && <Card className="break-all space-y-2">
      <p>Copy this token now. It is shown once.</p><code>{token}</code>
      <Button onClick={() => setToken("")}>Dismiss</Button>
    </Card>}
    <ConfirmDialog open={!!pending} onOpenChange={open => { if (!open) setPending(undefined); }}
      title={pending?.method === "DELETE" ? "Delete this entry?" : "Apply changes?"}
      description={pending?.path.endsWith("/confirm") ? "On restart, the backup replaces current data." :
        pending?.path === "/auth" ? "This changes sign-in requirements for all users." : "This changes the active server configuration."}
      onConfirm={() => { if (pending && (!readOnly || pending.path === "/read-only")) change.mutate(pending); setPending(undefined); }} />
  </Card>;
}
