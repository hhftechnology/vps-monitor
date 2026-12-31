import { ResourceListStatus } from "@/components/ResourceListStatus";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/design-system/components/Button";
import { Card } from "@/design-system/components/Card";
import { Tabs } from "@/design-system/components/Tabs";
import ConfirmDialog from "@/components/ConfirmDialog";
import { useContainers } from "@/hooks/use-containers";
import { apiClient } from "@/lib/api-client";
import { toast } from "@/lib/notifications";

function hostMessage(issue: {message?: string; error?: string}) {
  return issue.message || issue.error || "Host unavailable";
}

interface StackAction {
  host: string;
  project: string;
  action: "start" | "stop" | "restart";
}

function Stacks() {
  const {data, error, isLoading, isRefetching, refetch} = useContainers();
  const [pending, setPending] = useState<StackAction | null>(null);
  const qc = useQueryClient();
  const apply = useMutation({
    mutationFn: ({ host, project, action }: StackAction) => apiClient(
      "/api/v1/compose/" + encodeURIComponent(project) + "/" + action + "?" + new URLSearchParams({ host }),
      { method: "POST" }
    ),
    onSettled: () => qc.invalidateQueries({queryKey:["containers"]}),
    onSuccess: () => toast.success("Stack action completed"),
    onError: (err) => toast.error("Stack action failed", { description: err.message }),
  });
  const stacks = new Map<string, { host: string; project: string; names: string[] }>();
  for (const c of data?.containers ?? []) {
    const project = c.labels?.["com.docker.compose.project"];
    if (!project) continue;
    const key = JSON.stringify([c.host, project]);
    const stack = stacks.get(key) ?? {host:c.host, project, names:[]};
    stack.names.push(c.name);
    stacks.set(key, stack);
  }
  return <>
    <ResourceListStatus resource="stacks" loading={isLoading} error={error} retry={() => refetch()} retrying={isRefetching} stale={!!data} />
    {data?.hostErrors?.map(e => <p role="alert" key={e.host}>{e.host} · {hostMessage(e)}</p>)}
    {data && !error && !data.hostErrors?.length && !stacks.size && <p>No Compose projects on reachable hosts.</p>}
    {Array.from(stacks, ([key,{host, project, names}]) => (
      <Card key={key}>
        <h2 className="break-all font-semibold">{host} / {project}</h2>
        <p className="break-words text-content-subtle">{names.join(", ")}</p>
        {!error && data?.readOnly === false && <div className="flex flex-wrap gap-2">
          {(["start","stop","restart"] as const).map(action => (
            <Button key={action} appearance="secondary" className="capitalize" disabled={apply.isPending}
              onClick={() => setPending({host,project,action})}>{action}</Button>
          ))}
        </div>}
      </Card>
    ))}
    {pending && <ConfirmDialog open onOpenChange={open => { if (!open) setPending(null); }}
      title="Apply to the entire stack?" description={"This will " + pending.action + " every container in " + pending.project + " on " + pending.host + "."}
      destructive={pending.action !== "start"} onConfirm={() => {
        if (!error && data?.readOnly === false && !apply.isPending && stacks.has(JSON.stringify([pending.host, pending.project]))) apply.mutate(pending);
        setPending(null);
      }} />}
  </>;
}

interface Volume {name: string; driver: string; host: string; mountpoint: string; created: string}
function Volumes() {
  const {data, isLoading, error, refetch, isRefetching} = useQuery({
    queryKey: ["volumes"],
    queryFn: () => apiClient<{volumes: Volume[]; hostErrors?: {host: string; message: string}[]}>("/api/v1/volumes"),
  });
  if (isLoading || error) return <ResourceListStatus resource="volumes" loading={isLoading} error={error} retry={() => refetch()} retrying={isRefetching} stale={false} />;
  return <>
    {data?.hostErrors?.map(e => <p role="alert" key={e.host}>{e.host} · {hostMessage(e)}</p>)}
    {!data?.volumes?.length && <p>No volumes on reachable hosts.</p>}
    {data?.volumes?.map(v => <Card className="break-all" key={JSON.stringify([v.host,v.name])}>
      <h2 className="font-semibold">{v.name}</h2>
      <p className="text-content-subtle">{v.host} · {v.driver}</p>
      <code>{v.mountpoint}</code>
      {v.created && <p>{v.created}</p>}
    </Card>)}
  </>;
}

type Observation = {state: string; error?: string};
interface Health {
  status: string;
  hosts: (Observation & {host: string; containers: {id:string; name:string; live?: Observation; stored?: Observation}[]})[];
  storage?: Observation & {droppedLines: number; backlog:number; freeBytes:number};
}
function CollectionHealth() {
  const {data, error, isLoading, refetch, isRefetching} = useQuery({
    queryKey: ["collection-health"],
    queryFn: () => apiClient<Health>("/api/v1/health/collection"),
    refetchInterval: 15000,
  });
  if (!data || error) return <ResourceListStatus resource="collection health" loading={isLoading} error={error} retry={() => refetch()} retrying={isRefetching} stale={false} />;
  return <>
    <h2 className="font-semibold">Collection · {data.status}</h2>
    {data.storage && <Card>
      <p>Storage · {data.storage.state}</p>
      <p>{data.storage.droppedLines} dropped lines · {data.storage.backlog} queued</p>
      <p>{Math.floor(data.storage.freeBytes / 1048576)} MiB free</p>
      {data.storage.error && <p role="alert">{data.storage.error}</p>}
    </Card>}
    {data.hosts?.map(h => <Card key={h.host}>
      <h3 className="font-semibold">{h.host} · {h.state}</h3>
      {h.error && <p role="alert">{h.error}</p>}
      {h.containers?.map(c => <p key={c.id} className="break-all">{c.name} · Live {c.live?.state ?? "—"} · Stored {c.stored?.state ?? "—"}</p>)}
    </Card>)}
  </>;
}

export default function Infrastructure() {
  return <div className="mx-auto max-w-2xl space-y-4 p-4">
    <h1 className="text-xl font-bold">Infrastructure</h1>
    <Tabs defaultValue="stacks">
      <Tabs.List><Tabs.Tab value="stacks">Stacks</Tabs.Tab><Tabs.Tab value="volumes">Volumes</Tabs.Tab><Tabs.Tab value="health">Health</Tabs.Tab></Tabs.List>
      <Tabs.Panel className="space-y-3 pt-4" value="stacks"><Stacks /></Tabs.Panel>
      <Tabs.Panel className="space-y-3 pt-4" value="volumes"><Volumes /></Tabs.Panel>
      <Tabs.Panel className="space-y-3 pt-4" value="health"><CollectionHealth /></Tabs.Panel>
    </Tabs>
  </div>;
}
