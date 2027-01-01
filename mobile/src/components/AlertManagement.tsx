import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/design-system/components/Button";
import { Card } from "@/design-system/components/Card";
import { Input } from "@/design-system/components/Input";
import { Select } from "@/design-system/components/Select";
import { Switch } from "@/design-system/components/Switch";
import { Tabs } from "@/design-system/components/Tabs";
import ConfirmDialog from "@/components/ConfirmDialog";
import { apiClient } from "@/lib/api-client";
import { toast } from "@/lib/notifications";

interface Item {
  id: string;
  name?: string;
  type?: string;
  enabled?: boolean;
  active?: boolean;
  comment?: string;
  host?: string;
  hosts?: string[];
  url?: string;
  token?: string;
  target?: string;
  username?: string;
  from?: string;
  projects?: string[];
  containers?: string[];
  aboveBytes?: number;
  minLevel?: string;
  ruleName?: string;
  reason?: string;
  firedAt?: string;
  until?: string;
  endsAt?: string;
  pattern?: string;
  metric?: string;
  abovePercent?: number;
  events?: string[];
  threshold?: number;
  windowSeconds?: number;
  cooldownSeconds?: number;
}

type Group = "history" | "rules" | "channels" | "silences";
type Change = { path: string; method: "POST" | "PUT" | "DELETE"; body?: object };
const kinds = {
  rules: ["event", "log", "resource", "collection"],
  channels: ["webhook", "ntfy", "gotify", "telegram", "slack", "discord", "email", "pagerduty", "opsgenie"],
};
const splitNames = (text: string) => text.split(",").map(v => v.trim()).filter(Boolean);
const groups: Group[] = ["history", "rules", "channels", "silences"];

function Editor({ group, item, save, close, busy }: {
  group: Group;
  item?: Item;
  save: (body: object) => void;
  close: () => void;
  busy: boolean;
}) {
  const [type, setType] = useState(item?.type ?? (group === "channels" ? "webhook" : "event"));
  const [name, setName] = useState(item?.name ?? item?.comment ?? "");
  const [enabled, setEnabled] = useState(item?.enabled ?? true);
  const [host, setHost] = useState(item?.hosts?.join(", ") ?? item?.host ?? "");
  const [containers, setContainers] = useState(item?.containers?.join(", ") ?? "");
  const [projects, setProjects] = useState(item?.projects?.join(", ") ?? "");
  const [minLevel, setMinLevel] = useState(item?.minLevel ?? "");
  const [pattern, setPattern] = useState(item?.pattern ?? "");
  const [metric, setMetric] = useState(item?.metric ?? "cpu");
  const [percent, setPercent] = useState(String(item?.abovePercent || 80));
  const [events, setEvents] = useState(item?.events ?? ["die"]);
  const [minutes, setMinutes] = useState("60");
  const [url, setURL] = useState(item?.url ?? "");
  const [token, setToken] = useState(item?.token ?? "");
  const [target, setTarget] = useState(item?.target ?? "");
  const [user, setUser] = useState(item?.username ?? "");
  const [from, setFrom] = useState(item?.from ?? "");
  const [window, setWindow] = useState(String(item?.windowSeconds ?? 60));
  const [cooldown, setCooldown] = useState(String(item?.cooldownSeconds ?? 300));
  const [threshold, setThreshold] = useState(String(item?.threshold ?? 1));
  const submit = () => {
    if (group === "silences") {
      const duration = Number(minutes);
      if (!Number.isSafeInteger(duration) || duration < 1 || duration > 525600) {
        toast.error("Enter a duration in minutes");
        return;
      }
      save({ comment: name, host, endsAt: new Date(Date.now() + duration * 60000).toISOString() });
    } else if (group === "channels") {
      save({ name, type, enabled, url, token, username: user, target, from });
    } else {
      save({ name, type, enabled, threshold: Number(threshold), cooldownSeconds: Number(cooldown),
        windowSeconds: Number(window), hosts: splitNames(host),
        ...(type === "collection" ? {} : {containers: splitNames(containers), projects: splitNames(projects)}),
        ...(type === "event" ? { events } : {}),
        ...(type === "log" ? { pattern, minLevel } : {}),
        ...(type === "resource" ? { metric, ...(item?.aboveBytes && metric === "memory" ? { aboveBytes: item.aboveBytes } : { abovePercent: Number(percent) }) } : {}) });
    }
  };
  return <Card className="space-y-3">
    <label>{group === "silences" ? "Comment" : "Name"}<Input value={name} onChange={e => setName(e.target.value)} /></label>
    {group !== "silences" && <>
      <Select aria-label="Type" value={type} onValueChange={v => { if (typeof v === "string") setType(v); }}>
        {kinds[group === "channels" ? "channels" : "rules"].map(kind => <Select.Item key={kind} value={kind}>{kind}</Select.Item>)}
      </Select>
      <Switch label="Enabled" checked={enabled} onCheckedChange={setEnabled} />
    </>}
    {group !== "channels" && <label>{group === "silences" ? "Host (optional)" : "Hosts (optional, comma separated)"}<Input value={host} onChange={e => setHost(e.target.value)} /></label>}
    {group === "silences" && <label>Duration in minutes<Input type="number" min="1" value={minutes} onChange={e => setMinutes(e.target.value)} /></label>}
    {group === "channels" && <>
      {["webhook", "ntfy", "gotify", "slack", "discord", "email", "opsgenie", "pagerduty"].includes(type) &&
        <label>Endpoint<Input type="password" value={url} onChange={e => setURL(e.target.value)} /></label>}
      {["gotify", "telegram", "pagerduty", "opsgenie", "email"].includes(type) &&
        <label>Token or password<Input type="password" value={token} onChange={e => setToken(e.target.value)} /></label>}
      {["telegram", "email"].includes(type) && <label>Recipient<Input value={target} onChange={e => setTarget(e.target.value)} /></label>}
      {type === "email" && <>
        <label>Username<Input value={user} onChange={e => setUser(e.target.value)} /></label>
        <label>From<Input value={from} onChange={e => setFrom(e.target.value)} /></label>
      </>}
    </>}
    {group === "rules" && <>
      {type !== "collection" && <>
        <label>Containers (optional, comma separated)<Input value={containers} onChange={e => setContainers(e.target.value)} /></label>
        <label>Projects (optional, comma separated)<Input value={projects} onChange={e => setProjects(e.target.value)} /></label>
      </>}
      {type === "log" && <Select aria-label="Minimum severity" value={minLevel || "any"}
        onValueChange={value => setMinLevel(value === "any" ? "" : String(value))}>
        <Select.Item value="any">Any severity</Select.Item>
        {["TRACE", "DEBUG", "INFO", "WARN", "ERROR", "FATAL", "PANIC"].map(level =>
          <Select.Item key={level} value={level}>{level}</Select.Item>)}
      </Select>}
      {type === "event" && ["die", "oom", "unhealthy", "restart"].map(event =>
        <Switch key={event} label={event} checked={events.includes(event)}
          onCheckedChange={on => setEvents(on ? [...events, event] : events.filter(v => v !== event))} />)}
      {type === "log" && <label>Log pattern<Input value={pattern} onChange={e => setPattern(e.target.value)} /></label>}
      {type === "resource" && <>
        <Select aria-label="Metric" value={metric} onValueChange={v => { if (typeof v === "string") setMetric(v); }}>
          <Select.Item value="cpu">CPU</Select.Item><Select.Item value="memory">Memory</Select.Item>
        </Select>
        {item?.aboveBytes && metric === "memory" ? <p>Above {item.aboveBytes} bytes</p> : <label>Above percent<Input type="number" value={percent} onChange={e => setPercent(e.target.value)} /></label>}
      </>}
      {["event", "log"].includes(type) && <label>Occurrences<Input type="number" value={threshold} onChange={e => setThreshold(e.target.value)} /></label>}
      <label>Window in seconds<Input type="number" value={window} onChange={e => setWindow(e.target.value)} /></label>
      <label>Cooldown in seconds<Input type="number" value={cooldown} onChange={e => setCooldown(e.target.value)} /></label>
    </>}
    <div className="flex gap-2">
      <Button disabled={busy} onClick={submit}>Save</Button>
      <Button appearance="secondary" disabled={busy} onClick={close}>Cancel</Button>
    </div>
  </Card>;
}

export function AlertManagement({ readOnly }: { readOnly: boolean }) {
  const [group, setGroup] = useState<Group>("history");
  const [editor, setEditor] = useState<Item | null>();
  const [remove, setRemove] = useState<string>();
  const qc = useQueryClient();
  const key = ["alert-management", group];
  const path = `/api/v1/alerts/${group}`;
  const list = useQuery({
    queryKey: key,
    queryFn: () => apiClient<Record<string, Item[]>>(path),
    refetchInterval: group === "history" ? 10000 : false,
  });
  const items = list.data?.[group === "history" ? "alerts" : group] ?? [];
  const change = useMutation({
    mutationFn: ({ path, method, body }: Change) => apiClient(path, { method, body: body && JSON.stringify(body) }),
    onSuccess: () => {
      setEditor(undefined);
      toast.success("Changes saved");
      void qc.invalidateQueries({ queryKey: key });
    },
    onError: error => toast.error(error.message),
  });
  return <section className="mb-4 space-y-3">
    <Tabs value={group} onValueChange={v => {
      if (groups.includes(v as Group)) setGroup(v as Group);
      setEditor(undefined);
    }}>
      <Tabs.List className="flex overflow-x-auto">
        {groups.map(v => <Tabs.Tab key={v} value={v}>{v[0].toUpperCase() + v.slice(1)}</Tabs.Tab>)}
      </Tabs.List>
    </Tabs>
    {list.error && <p role="alert">{list.error.message}</p>}
    {!readOnly && editor === undefined && <Button disabled={change.isPending} onClick={() => {
      if (group === "history") setRemove(path);
      else setEditor(null);
    }}>{group === "history" ? "Clear history" : "Add"}</Button>}
    {!readOnly && editor !== undefined && <Editor key={editor?.id ?? group} group={group} item={editor ?? undefined}
      busy={change.isPending} close={() => setEditor(undefined)}
      save={body => change.mutate({ method: editor ? "PUT" : "POST", path: editor ? path + "/" + encodeURIComponent(editor.id) : path, body })} />}
    {items.map(item => {
      const target = path + "/" + encodeURIComponent(item.id);
      return <Card key={item.id} className="space-y-2">
        <h3 className="font-semibold">{item.name || item.ruleName || item.comment || item.type || "Silence"}</h3>
        <p>{item.reason || item.type} {item.host} {item.enabled === false && "Disabled"}</p>
        {item.firedAt && <time>{new Date(item.firedAt).toLocaleString()}</time>}
        {item.endsAt && <p>Ends {new Date(item.endsAt).toLocaleString()}</p>}
        {!readOnly && group !== "history" && <div className="flex flex-wrap gap-2">
          {group !== "silences" && <Button appearance="secondary" onClick={() => setEditor(item)}>Edit</Button>}
          {group === "channels" && <Button appearance="secondary" disabled={change.isPending} onClick={() => change.mutate({method:"POST",path:target + "/test"})}>Test</Button>}
          <Button appearance="secondary" disabled={change.isPending} onClick={() => setRemove(target)}>Delete</Button>
        </div>}
      </Card>;
    })}
    {list.isSuccess && items.length === 0 && <p>No {group === "history" ? "recorded alerts" : group}.</p>}
    <ConfirmDialog open={!!remove} onOpenChange={open => { if (!open) setRemove(undefined); }}
      title={group === "history" ? "Clear alert history?" : "Delete this entry?"}
      description="This change is permanent." destructive onConfirm={() => {
        if (remove && !readOnly) change.mutate({ method: "DELETE", path: remove });
        setRemove(undefined);
      }} />
  </section>;
}
