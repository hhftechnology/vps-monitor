import { cn } from "@/lib/utils";
import { Play, Square, RotateCw, Trash2 } from "lucide-react";
import { Button } from "@/design-system/components/Button";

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
  readOnly?: boolean;
  onStart?: (id: string, host: string) => void;
  onStop?: (id: string, host: string) => void;
  onRestart?: (id: string, host: string) => void;
  onRemove?: (id: string, host: string) => void;
  onClick?: (id: string, host: string) => void;
}

const stateStyles: Record<string, string> = {
  running: "status-running",
  exited: "status-stopped",
  paused: "status-paused",
  restarting: "status-restarting",
  dead: "status-stopped",
};

const ContainerCard = ({
  container,
  readOnly = false,
  onStart,
  onStop,
  onRestart,
  onRemove,
  onClick,
}: ContainerCardProps) => {
  const host = container.host || "";

  return (
    <div
      className="glass-panel rounded-xl p-4 animate-fade-in cursor-pointer active:scale-[0.98] transition-transform"
      onClick={() => onClick?.(container.id, host)}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 mb-1">
            <div className={cn("status-dot", stateStyles[container.state])} />
            <span className="font-semibold text-sm truncate">{container.name}</span>
          </div>
          <p className="text-xs text-content-subtle truncate font-mono">{container.image}</p>
          <p className="text-xs text-content-subtle mt-1">{container.status}</p>
          {container.historicalStats && (
            <p className="text-[10px] text-content-subtle mt-1">
              1h avg: CPU {container.historicalStats.cpu_1h.toFixed(1)}% / RAM {container.historicalStats.memory_1h.toFixed(1)}%
            </p>
          )}
          <div className="flex items-center gap-2 mt-0.5">
            {container.host && (
              <p className="text-[10px] text-content-subtle">{container.host}</p>
            )}
            {container.labels?.["coolify.managed"] === "true" && (
              <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-feedback-info-foreground/20 text-feedback-info-foreground font-medium">Coolify</span>
            )}
          </div>
        </div>
        {!readOnly && (
          <div className="flex gap-1" onClick={(e) => e.stopPropagation()}>
            {container.state !== "running" && (
              <Button appearance="ghost" size="large" className="h-7 w-7" onClick={() => onStart?.(container.id, host)}>
                <Play className="h-3.5 w-3.5 text-feedback-success-foreground" />
              </Button>
            )}
            {container.state === "running" && (
              <Button appearance="ghost" size="large" className="h-7 w-7" onClick={() => onStop?.(container.id, host)}>
                <Square className="h-3.5 w-3.5 text-feedback-danger-foreground" />
              </Button>
            )}
            <Button appearance="ghost" size="large" className="h-7 w-7" onClick={() => onRestart?.(container.id, host)}>
              <RotateCw className="h-3.5 w-3.5" />
            </Button>
            <Button appearance="ghost" size="large" className="h-7 w-7" onClick={() => onRemove?.(container.id, host)}>
              <Trash2 className="h-3.5 w-3.5 text-feedback-danger-foreground" />
            </Button>
          </div>
        )}
      </div>
    </div>
  );
};

export default ContainerCard;
