import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/design-system/components/Button";
import { Card } from "@/design-system/components/Card";
import { Input } from "@/design-system/components/Input";
import { Select } from "@/design-system/components/Select";
import ConfirmDialog from "@/components/ConfirmDialog";
import { apiClient } from "@/lib/api-client";
import { toast } from "@/lib/notifications";

interface Limits {
  memoryBytes: number;
  nanoCPUs: number;
}

interface Resources extends Limits {
  restartPolicy: { name: string; maximumRetryCount: number };
  owner?: { platform: string; persistent: boolean; configured?: Limits; reason?: string };
}

type Action = "save" | "deploy" | "update";
const MB = 1024 ** 2;
const CPU = 1e9;

type Props = {
  id: string;
  host: string;
  readOnly: boolean;
};
export default function ContainerResources(props: Props) {
  return <ResourceEditor key={JSON.stringify([props.host, props.id])} {...props} />;
}

function ResourceEditor({ id, host, readOnly }: Props) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const endpoint = `/api/v1/containers/${encodeURIComponent(id)}`;
  const params = new URLSearchParams({ host });
  const key = ["resources", id, host];
  const resources = useQuery({
    queryKey: key,
    queryFn: () => apiClient<Resources>(`${endpoint}/resources?${params}`),
  });
  const [editing, setEditing] = useState(false);
  const [memory, setMemory] = useState("");
  const [cpu, setCPU] = useState("");
  const [restart, setRestart] = useState("no");
  const [retries, setRetries] = useState("0");
  const [pending, setPending] = useState<Action>();
  const [imageStatus, setImageStatus] = useState("");
  const data = resources.data;
  const owner = data?.owner;
  const managed = !!owner && owner.platform !== "compose";
  const limits = owner?.configured ?? data;
  const check = useMutation({
    mutationFn: () => apiClient<{ image_update: { status: string; reason?: string } }>(
      `${endpoint}/image/check?${params}`, { method: "POST" }),
    onSuccess: ({ image_update: image }) => setImageStatus(image.reason || image.status),
    onError: error => toast.error(error.message),
  });
  const change = useMutation({
    mutationFn: (action: Action) => {
      if (action !== "save") {
        const path = action === "update" ? "image/update" : "resources/deploy";
        return apiClient<{ message: string; new_container_id?: string }>(`${endpoint}/${path}?${params}`, { method: "POST" });
      }
      const memoryBytes = Math.round(Number(memory) * MB);
      const nanoCPUs = Math.round(Number(cpu) * CPU);
      if (!memory.trim() || !cpu.trim() || !Number.isSafeInteger(memoryBytes) ||
          !Number.isSafeInteger(nanoCPUs) || memoryBytes < 0 || nanoCPUs < 0) {
        throw new Error("Enter nonnegative memory and CPU limits");
      }
      const maximumRetryCount = restart === "on-failure" ? Number(retries) : 0;
      if (!Number.isSafeInteger(maximumRetryCount) || maximumRetryCount < 0) {
        throw new Error("Enter a nonnegative retry count");
      }
      const body = managed ? { memoryBytes, nanoCPUs } :
        { memoryBytes, nanoCPUs, restartPolicy: { name: restart, maximumRetryCount } };
      return apiClient<{ message: string; new_container_id?: string }>(`${endpoint}/resources?${params}`, {
        method: "PUT", body: JSON.stringify(body),
      });
    },
    onSuccess: result => {
      setEditing(false);
      toast.success(result.message);
      void qc.invalidateQueries({ queryKey: ["containers"] });
      if (result.new_container_id && result.new_container_id !== id) {
        navigate("/container/" + encodeURIComponent(result.new_container_id) + "?" + params, { replace: true });
      } else {
        void qc.invalidateQueries({ queryKey: key });
      }
    },
    onError: error => {
      toast.error(error.message);
      void qc.invalidateQueries({ queryKey: key });
    },
  });
  const busy = change.isPending || check.isPending;
  const canEdit = !readOnly && (!managed || owner?.persistent);
  return <div className="space-y-3">
    <Card className="space-y-2">
      <h2 className="font-semibold">Image</h2>
      <Button appearance="secondary" disabled={busy} onClick={() => check.mutate()}>Check for updates</Button>
      {imageStatus && <p role="status">{imageStatus}</p>}
      {!readOnly && data && !resources.error && !owner && <Button disabled={busy} onClick={() => setPending("update")}>Update image</Button>}
    </Card>
    {resources.error && <p role="alert">{resources.error.message}</p>}
    {data && limits && <Card className="space-y-3">
      <h2 className="font-semibold">Container limits</h2>
      <p>Live memory {data.memoryBytes / MB} MiB · CPU {data.nanoCPUs / CPU} cores</p>
      <p>Restart policy {data.restartPolicy.name || "no"}</p>
      {owner && <p>{owner.platform} · {owner.reason || (managed ? "Deploy saved changes to apply them." : "Keep limits in the Compose file for future deployments.")}</p>}
      {owner?.configured && <p>Saved memory {limits.memoryBytes / MB} MiB · CPU {limits.nanoCPUs / CPU} cores</p>}
      {canEdit && !editing && <Button disabled={busy} onClick={() => {
        setMemory(String(limits.memoryBytes / MB));
        setCPU(String(limits.nanoCPUs / CPU));
        setRestart(data.restartPolicy.name || "no");
        setRetries(String(data.restartPolicy.maximumRetryCount));
        setEditing(true);
      }}>Edit limits</Button>}
      {canEdit && managed && !editing && <Button disabled={busy} onClick={() => setPending("deploy")}>Deploy</Button>}
      {canEdit && editing && <>
        <p>Use zero for unlimited resources.</p>
        <label>Memory in MiB<Input type="number" min="0" value={memory} onChange={e => setMemory(e.target.value)} /></label>
        <label>CPU cores<Input type="number" min="0" step="any" value={cpu} onChange={e => setCPU(e.target.value)} /></label>
        {!managed && <>
          <Select aria-label="Restart policy" value={restart} onValueChange={v => { if (typeof v === "string") setRestart(v); }}>
            {["no", "always", "on-failure", "unless-stopped"].map(v => <Select.Item key={v} value={v}>{v}</Select.Item>)}
          </Select>
          {restart === "on-failure" && <label>Maximum retries<Input type="number" min="0" value={retries} onChange={e => setRetries(e.target.value)} /></label>}
        </>}
        <Button disabled={busy} onClick={() => setPending("save")}>Save</Button>
        <Button appearance="secondary" disabled={busy} onClick={() => setEditing(false)}>Cancel</Button>
      </>}
    </Card>}
    <ConfirmDialog open={!!pending} onOpenChange={open => { if (!open) setPending(undefined); }}
      title={pending === "update" ? "Update image?" : pending === "deploy" ? "Deploy saved limits?" : "Save limits?"}
      description={pending === "update" ? "This can pull a new image and recreate the container." :
        pending === "deploy" ? "The deployment may restart this workload." :
        managed ? "The limits will be saved for the next deployment." : "Apply the limits to this container."}
      onConfirm={() => { if (pending && !readOnly) change.mutate(pending); setPending(undefined); }} />
  </div>;
}
