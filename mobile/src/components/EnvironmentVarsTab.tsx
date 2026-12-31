import { IconButton } from "@/components/IconButton";
import { Skeleton } from "@/design-system/components/Skeleton";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiClient } from "@/lib/api-client";
import { Button } from "@/design-system/components/Button";
import { Select } from "@/design-system/components/Select";
import { TextArea } from "@/design-system/components/TextArea";
import { Input } from "@/design-system/components/Input";
import { Loader2, Plus, Trash2, Save, AlertCircle } from "lucide-react";
import { toast } from "@/lib/notifications";
import ConfirmDialog from "@/components/ConfirmDialog";

interface Resource {
  id: string;
  type: string;
  name: string;
  project: string;
  environment: string;
  mapping_revision: string;
}

interface EnvResponse {
  source: "docker" | "coolify" | "dokploy";
  variables?: { uuid: string; key: string; value: string | null; is_preview: boolean }[];
  resources?: Resource[];
  configuration?: { text: string | null; revision: string };
  plain_compose_allowed?: boolean;
  plain_compose?: boolean;
  mapping_required?: boolean;
  env: Record<string, string>;
}

interface EnvironmentVarsTabProps {
  containerId: string;
  host: string;
  readOnly?: boolean;

}

const EnvironmentVarsTab = ({ containerId, host, readOnly = false }: EnvironmentVarsTabProps) => {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [editing, setEditing] = useState(false);
  const [editedEnv, setEditedEnv] = useState<Record<string, string>>({});
  const [newKey, setNewKey] = useState("");
  const [newValue, setNewValue] = useState("");
  const [confirmSave, setConfirmSave] = useState(false);

  const [mapping, setMapping] = useState<Resource>();
  const [direct, setDirect] = useState(false);
  const [text, setText] = useState("");
  const [deploy, setDeploy] = useState(false);
  const params = new URLSearchParams({ host });
  if (mapping) {
    params.set("resource", mapping.id);
    params.set("resource_type", mapping.type);
    params.set("mapping_revision", mapping.mapping_revision);
    params.set("confirmed", "true");
  }
  if (direct) {
    params.set("platform", "docker");
    params.set("confirmed", "true");
  }
  const endpoint = `/api/v1/containers/${encodeURIComponent(containerId)}/env`;
  const { data, isLoading, error, refetch } = useQuery({
    gcTime: 0,
    queryKey: ["container-env", containerId, host, params.toString()],
    queryFn: async () => {
      return apiClient<EnvResponse>(`${endpoint}?${params}`);
    },
  });

  const managed = data?.source === "coolify" || data?.source === "dokploy";
  const { mutate: saveEnv, isPending: saving } = useMutation({
    gcTime: 0,
    mutationFn: async (env: Record<string, string>) => {
      if (!data) throw new Error("Load the current environment first");
      let body: object = { env };
      if (data.source === "coolify") {
        const changes = [];
        for (const key of new Set([...Object.keys(data.env), ...Object.keys(env)])) {
          if (data.env[key] === env[key]) continue;
          const previous = data.variables?.find(item => item.key === key && !item.is_preview);
          if (previous && previous.value === null) throw new Error("Cannot replace a hidden value");
          changes.push({ key, uuid: previous?.uuid, expected_value: previous?.value ?? null,
            value: env[key], remove: !(key in env), is_preview: false });
        }
        if (!changes.length) throw new Error("No changes to save");
        body = { changes };
      } else if (data.source === "dokploy") {
        if (!mapping || !data.configuration) throw new Error("Select a deployment first");
        body = { text, revision: data.configuration.revision };
      }
      return apiClient<{ message: string; new_container_id?: string }>(`${endpoint}?${params}`, {
        method: "PUT", body: JSON.stringify(body),
      });
    },
    onSuccess: (result) => {
      toast.success(result.message);
      setEditing(false);
      setText("");
      setEditedEnv({});
      if (result.new_container_id && result.new_container_id !== containerId) {
        navigate("/container/" + encodeURIComponent(result.new_container_id) + "?" + new URLSearchParams({host}), {replace: true});
      }
      queryClient.invalidateQueries({ queryKey: ["container-env", containerId] });
      queryClient.invalidateQueries({ queryKey: ["containers"] });
    },
    onError: (err) => {
      queryClient.invalidateQueries({ queryKey: ["container-env", containerId] });
      setEditing(false);
      toast.error("Failed to update environment variables", {
        description: err instanceof Error ? err.message : "Unknown error",
      });
    },
  });

  const deployMutation = useMutation({
    mutationFn: () => apiClient<{ message: string }>(`${endpoint}/deploy?${params}`, { method: "POST" }),
    onSuccess: result => toast.success(result.message),
    onError: error => toast.error(error.message),
  });

  const startEditing = () => {
    setText(data?.configuration?.text ?? "");
    setEditedEnv({ ...data?.env });
    setEditing(true);
  };

  const handleAddVar = () => {
    if (!newKey.trim()) return;
    setEditedEnv((prev) => ({ ...prev, [newKey.trim()]: newValue }));
    setNewKey("");
    setNewValue("");
  };

  const handleRemoveVar = (key: string) => {
    setEditedEnv((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const handleSave = () => {
    setConfirmSave(true);
  };

  const env = editing ? editedEnv : (data?.env || {});
  const entries = Object.entries(env).sort(([a], [b]) => a.localeCompare(b));

  if (isLoading) {
    return (
      <div role="region" aria-busy="true" aria-label="Loading environment variables" className="space-y-3">
        <span className="sr-only">Loading environment variables…</span>
        <Skeleton className="w-1/2 h-8" />
        <Skeleton className="w-full h-32 rounded-xl" />
      </div>
    );
  }

  if (error) {
    return (
      <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-feedback-danger-foreground bg-feedback-danger-foreground/10 rounded-lg px-3 py-2">
        <AlertCircle className="h-4 w-4 shrink-0" />
        Failed to load environment variables
        <Button appearance="secondary" onClick={() => void refetch()}>Retry</Button>
      </div>
    );
  }

  if (data?.mapping_required) {
    return <div className="space-y-3">
      <p>Choose the deployment that owns this container.</p>
      <Select aria-label="Deployment" placeholder="Select a deployment" onValueChange={value => {
        setMapping(data.resources?.find(item => `${item.type}/${item.id}` === value));
      }}>
        {data.resources?.map(item => <Select.Item value={`${item.type}/${item.id}`} key={`${item.type}/${item.id}`}>
          {item.project} / {item.environment} / {item.name}
        </Select.Item>)}
      </Select>
      {data.plain_compose_allowed && <Button appearance="secondary" onClick={() => setDirect(true)}>Use Docker Compose</Button>}
    </div>;
  }

  return (
    <div className="space-y-3">
      {managed && <p>Saved in {data?.source === "coolify" ? "Coolify" : "Dokploy"}. Deploy to apply changes.</p>}
      {mapping && <Button appearance="secondary" disabled={saving} onClick={() => {setEditing(false);setMapping(undefined)}}>Change deployment</Button>}
      {managed && !readOnly && !editing && <Button disabled={deployMutation.isPending} onClick={() => setDeploy(true)}>Deploy</Button>}
      {data?.source === "dokploy" && <TextArea aria-label="Environment file" readOnly={!editing}
        value={editing ? text : data.configuration?.text ?? ""} onValueChange={setText} />}
      <ConfirmDialog open={deploy} onOpenChange={setDeploy} title="Deploy saved configuration?"
        description="This requests a deployment and may restart the workload."
        onConfirm={() => {setDeploy(false); if (!readOnly && !deployMutation.isPending) deployMutation.mutate()}} />
      {readOnly && (
        <div className="rounded-lg bg-feedback-warning-foreground/10 px-3 py-2 text-xs text-feedback-warning-foreground">
          Environment variables are view-only while the server is in read-only mode.
        </div>
      )}

      <div className="flex items-center justify-between">
        <p className="text-xs text-content-subtle">{data?.source === "dokploy" ? "Environment file" : entries.length} {data?.source !== "dokploy" && (entries.length === 1 ? "variable" : "variables")}</p>
        {!editing && !readOnly ? (
          <Button size="default" appearance="secondary" onClick={startEditing}>Edit</Button>
        ) : editing ? (
          <div className="flex gap-2">
            <Button size="default" appearance="ghost" onClick={() => setEditing(false)} disabled={saving}>Cancel</Button>
            <Button size="default" onClick={handleSave} disabled={saving}>
              {saving ? <Loader2 className="h-3 w-3 animate-spin" /> : <Save className="h-3 w-3" />}
              Save
            </Button>
          </div>
        ) : null}
      </div>

      {editing && data?.source !== "dokploy" && (
        <div className="flex gap-2">
          <Input
            aria-label="New variable name"
            placeholder="KEY"
            value={newKey}
            onChange={(e) => setNewKey(e.target.value.toUpperCase())}
            className="h-10 text-sm font-mono min-w-0 flex-1"
          />
          <Input
            aria-label="New variable value"
            placeholder="value"
            value={newValue}
            onChange={(e) => setNewValue(e.target.value)}
            className="h-10 text-sm font-mono min-w-0 flex-1"
          />
          <IconButton aria-label="Add variable" onClick={handleAddVar}>
            <Plus className="size-4" />
          </IconButton>
        </div>
      )}

      <div className="glass-panel rounded-xl divide-y divide-border/50">
        {entries.length === 0 && (
          <p className="text-center text-content-subtle text-xs py-6">No environment variables</p>
        )}
        {entries.map(([key, value]) => (
          <div key={key} className="flex items-center gap-2 px-3 py-2">
            <span className="text-xs font-mono font-semibold text-action-primary-background break-all max-w-1/2">{key}</span>
            <span className="text-xs text-content-subtle">=</span>
            {editing ? (
              <Input
                aria-label={`Value for ${key}`}
                value={value}
                onChange={(e) => setEditedEnv((prev) => ({ ...prev, [key]: e.target.value }))}
                className="h-10 text-sm font-mono min-w-0 flex-1 px-1"
              />
            ) : (
              <span className="text-xs font-mono text-content-subtle truncate flex-1">{value}</span>
            )}
            {editing && (
              <IconButton aria-label={`Remove variable ${key}`} onClick={() => handleRemoveVar(key)}>
                <Trash2 className="size-4 text-feedback-danger-foreground" />
              </IconButton>
            )}
          </div>
        ))}
      </div>

      <ConfirmDialog
        open={confirmSave}
        onOpenChange={setConfirmSave}
        title="Update Environment Variables"
        description={managed ? "Save the configuration for the next deployment." : "The container will restart with the new environment variables."}
        confirmLabel={managed ? "Save" : "Update & Recreate"}
        onConfirm={() => {
          setConfirmSave(false);
          if (!readOnly && !saving) saveEnv(editedEnv);
        }}
      />
    </div>
  );
};

export default EnvironmentVarsTab;
