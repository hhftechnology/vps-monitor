import { useState } from "react";
import { Link } from "react-router-dom";
import { Play, Square, RotateCw, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import ConfirmDialog from "@/components/ConfirmDialog";
import { IconButton } from "@/components/IconButton";

export interface ContainerInfo {
  id: string;
  name: string;
  image: string;
  state: "running" | "exited" | "paused" | "restarting" | "dead";
  status: string;
  host?: string;
  labels?: Record<string, string>;
  historicalStats?: {
    cpu_1h: number;
    memory_1h: number;
    cpu_12h: number;
    memory_12h: number;
  };
}

interface ContainerCardProps {
  container: ContainerInfo;
  readOnly: boolean;
  busy: boolean;
  onAction: (id: string, host: string, action: "start" | "stop" | "restart" | "remove") => void;
}

const stateStyles: Record<string, string> = {
  running: "status-running",
  exited: "status-stopped",
  paused: "status-paused",
  restarting: "status-restarting",
  dead: "status-stopped",
};

const ContainerCard = ({ container, readOnly, busy, onAction }: ContainerCardProps) => {
  const [confirming, setConfirming] = useState(false);
  const { id, host = "", name, state, historicalStats } = container;
  const target = host ? `${name} on ${host}` : name;

  return (
    <article className="glass-panel rounded-xl p-4">
      <Link
        to={`/container/${encodeURIComponent(id)}?host=${encodeURIComponent(host)}`}
        aria-label={`View ${target}`}
        className="block space-y-1 rounded-md focus-visible:outline-2 focus-visible:outline-offset-2"
      >
        <div className="flex items-center gap-2">
          <div className={cn("status-dot shrink-0", stateStyles[state])} />
          <span className="font-semibold text-sm truncate">{name}</span>
        </div>
        <p className="text-sm text-content-subtle truncate font-mono">{container.image}</p>
        <p className="text-sm text-content-subtle">{container.status}</p>
        {historicalStats && (
          <p className="text-sm text-content-subtle">
            1h avg: CPU {historicalStats.cpu_1h.toFixed(1)}% / RAM {historicalStats.memory_1h.toFixed(1)}%
          </p>
        )}
        <div className="flex items-center gap-2">
          {host && <p className="text-sm text-content-subtle truncate">{host}</p>}
          {container.labels?.["coolify.managed"] === "true" && (
            <span className="text-xs px-1.5 py-0.5 rounded-full bg-feedback-info-foreground/20 text-feedback-info-foreground">Coolify</span>
          )}
        </div>
      </Link>
      {!readOnly && host && (
        <div className="flex gap-2 mt-2 pt-2 border-t border-surface-border">
          {state === "running" ? (
            <IconButton aria-label={`Stop ${target}`} disabled={busy} onClick={() => onAction(id, host, "stop")}>
              <Square className="size-4 text-feedback-danger-foreground" />
            </IconButton>
          ) : (
            <IconButton aria-label={`Start ${target}`} disabled={busy} onClick={() => onAction(id, host, "start")}>
              <Play className="size-4 text-feedback-success-foreground" />
            </IconButton>
          )}
          <IconButton aria-label={`Restart ${target}`} disabled={busy} onClick={() => onAction(id, host, "restart")}>
            <RotateCw className="size-4" />
          </IconButton>
          <IconButton aria-label={`Remove ${target}`} className="ml-auto" disabled={busy} onClick={() => setConfirming(true)}>
            <Trash2 className="size-4 text-feedback-danger-foreground" />
          </IconButton>
          {confirming && (
            <ConfirmDialog
              open
              onOpenChange={setConfirming}
              title="Remove container?"
              description={`Remove ${target}? Data in its writable layer will be lost.`}
              destructive
              confirmLabel="Remove"
              onConfirm={() => { if (!busy) onAction(id, host, "remove"); }}
            />
          )}
        </div>
      )}
    </article>
  );
};

export default ContainerCard;
