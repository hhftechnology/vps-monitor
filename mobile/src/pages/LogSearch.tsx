import { Skeleton } from "@/design-system/components/Skeleton";
import { useState } from "react";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { Pin, PinOff, Search } from "lucide-react";
import { Button } from "@/design-system/components/Button";
import { Card } from "@/design-system/components/Card";
import { Input } from "@/design-system/components/Input";
import { Select } from "@/design-system/components/Select";
import { Switch } from "@/design-system/components/Switch";
import { apiClient } from "@/lib/api-client";

interface StoredContainer {
  host: string;
  name: string;
  removed: boolean;
  composeProject?: string;
}
interface Entry {
  host: string;
  containerName: string;
  timestamp: string;
  message: string;
  level: string;
  raw: string;
}
interface Page {
  logs: Entry[];
  nextCursor?: string;
}

const levels = ["TRACE", "DEBUG", "INFO", "WARN", "ERROR", "FATAL", "PANIC", "UNKNOWN"];

export default function LogSearch() {
  const [params] = useSearchParams();
  const [target, setTarget] = useState({
    host: params.get("host") || "",
    container: params.get("container") || "",
    project: params.get("project") || "",
  });
  const [search, setSearch] = useState("");
  const [regex, setRegex] = useState(false);
  const [level, setLevel] = useState("all");
  const [since, setSince] = useState("");
  const [until, setUntil] = useState("");
  const [pins, setPins] = useState<Entry[]>([]);
  const [query, setQuery] = useState(() => new URLSearchParams(target).toString());
  const status = useQuery({
    queryKey: ["history-status"],
    queryFn: () => apiClient<{enabled: boolean; dbSizeBytes?: number}>("/api/v1/history/status"),
  });
  const sources = useQuery({
    queryKey: ["history-containers"],
    queryFn: () => apiClient<{containers: StoredContainer[]}>("/api/v1/history/containers"),
    enabled: !!status.data?.enabled,
  });
  const logs = useInfiniteQuery({
    queryKey: ["history-logs", query],
    enabled: !!status.data?.enabled,
    initialPageParam: "",
    getNextPageParam: (page: Page) => page.nextCursor || undefined,
    queryFn: ({ pageParam, signal }) => {
      const values = new URLSearchParams(query);
      values.set("limit", "100");
      if (pageParam) values.set("cursor", pageParam);
      return apiClient<Page>("/api/v1/history/logs?" + values, { signal });
    },
    retry: false,
  });

  function submit() {
    const next = new URLSearchParams({ ...target, search, regex: String(regex) });
    if (level !== "all") next.set("levels", level);
    if (since) next.set("since", new Date(since).toISOString());
    if (until) next.set("until", new Date(until).toISOString());
    if (next.toString() === query) void logs.refetch();
    else setQuery(next.toString());
  }

  const projects = new Map<string, string>();
  const hosts = new Set<string>();
  for (const source of sources.data?.containers ?? []) {
    hosts.add(source.host);
    if (source.composeProject) {
      const key = JSON.stringify({host: source.host, container: "", project: source.composeProject});
      projects.set(key, source.host + " / Stack: " + source.composeProject);
    }
  }
  const lines = logs.data?.pages.flatMap(page => page.logs) ?? [];
  const error = status.error || sources.error || logs.error;
  const lineKey = (line: Entry) => JSON.stringify([line.host, line.containerName, line.timestamp, line.raw]);
  function renderLine(line: Entry, index: number) {
    const pinned = pins.some(pin => lineKey(pin) === lineKey(line));
    return (
      <li key={index} className="border-b border-surface-border py-2">
        <div className="flex items-center justify-between gap-2 text-sm text-content-subtle">
          <div className="break-all">
            {line.host} / {line.containerName} · {line.level}
            <time className="block" dateTime={line.timestamp}>{new Date(line.timestamp).toLocaleString()}</time>
          </div>
          <Button appearance="ghost" startIcon={pinned ? PinOff : Pin} aria-label={pinned ? "Unpin line" : "Pin line"}
            onClick={() => setPins(pinned ? pins.filter(pin => lineKey(pin) !== lineKey(line)) : [...pins, line])} />
        </div>
        <pre className="whitespace-pre-wrap break-all font-mono text-sm">{line.message || line.raw}</pre>
      </li>
    );
  }

  return (
    <div className="mx-auto max-w-2xl space-y-4 p-4">
      <h1 className="text-xl font-bold">Stored logs</h1>
      {status.isLoading && <div role="status" aria-busy="true"><span className="sr-only">Checking storage…</span><Skeleton className="h-24 w-full" /></div>}
      {status.data?.enabled === false && <p>Log storage is disabled on this server.</p>}
      {status.data?.enabled && <>
        <Card>
          <form className="space-y-3" onSubmit={event => { event.preventDefault(); submit(); }}>
            <Input aria-label="Search logs" placeholder="Search stored logs" value={search} onChange={event => setSearch(event.target.value)} />
            <Switch label="Regular expression" checked={regex} onCheckedChange={setRegex} />
            <Select aria-label="Log source" value={JSON.stringify(target)} onValueChange={value => {
              if (typeof value === "string") setTarget(JSON.parse(value));
            }}>
              <Select.Item value={JSON.stringify({host:"",container:"",project:""})}>All hosts and containers</Select.Item>
              {Array.from(hosts, host => <Select.Item key={host} value={JSON.stringify({host, container:"", project:""})}>{host} / All containers</Select.Item>)}
              {Array.from(projects, ([key, label]) => <Select.Item key={key} value={key}>{label}</Select.Item>)}
              {(sources.data?.containers ?? []).map(source => {
                const key = JSON.stringify({ host: source.host, container: source.name, project: "" });
                return <Select.Item key={key} value={key}>{source.host} / {source.name}{source.removed ? " (removed)" : ""}</Select.Item>;
              })}
            </Select>
            <Select aria-label="Log level" value={level} onValueChange={value => setLevel(String(value))}>
              <Select.Item value="all">All levels</Select.Item>
              {levels.map(name => <Select.Item key={name} value={name}>{name}</Select.Item>)}
            </Select>
            <div className="grid gap-2 sm:grid-cols-2">
              <label>From<Input type="datetime-local" max={until} value={since} onChange={event => setSince(event.target.value)} /></label>
              <label>Until<Input type="datetime-local" min={since} value={until} onChange={event => setUntil(event.target.value)} /></label>
            </div>
            <Button size="large" className="w-full" type="submit" startIcon={Search}>Search logs</Button>
          </form>
        </Card>
        {pins.length > 0 && <Card><h2 className="font-semibold">Pinned in this view</h2><ol>{pins.map(renderLine)}</ol></Card>}
        {logs.isFetching && <p role="status" aria-busy="true">Searching…</p>}
        {!lines.length && logs.isSuccess && <p>{logs.hasNextPage ? "No matches in this segment." : "No matching logs."}</p>}
        <ol>{lines.map(renderLine)}</ol>
        {logs.hasNextPage && <Button appearance="secondary" disabled={logs.isFetching} onClick={() => void logs.fetchNextPage()}>Search older logs</Button>}
      </>}
      {error && <div role="alert" className="space-y-3">
        <p className="break-words text-content-danger">{error.message}</p>
        <Button appearance="secondary" onClick={() => {
          if (status.error) void status.refetch();
          else if (sources.error) void sources.refetch();
          else void logs.refetch();
        }}>Retry</Button>
      </div>}
    </div>
  );
}
