import { Cpu, MemoryStick, HardDrive, Box } from "lucide-react";
import type { SystemStatsData } from "@/hooks/use-system-stats";
import { formatPercent } from "@/lib/number-format";

interface StatCardProps {
  icon: React.ElementType;
  label: string;
  value: string;
  subValue?: string;
  percent?: number;
  color: "primary" | "info" | "warning" | "success";
}

const colorMap = {
  primary: { bg: "bg-action-primary-background/10", text: "text-action-primary-background", bar: "bg-action-primary-background" },
  info: { bg: "bg-feedback-info-foreground/10", text: "text-feedback-info-foreground", bar: "bg-feedback-info-foreground" },
  warning: { bg: "bg-feedback-warning-foreground/10", text: "text-feedback-warning-foreground", bar: "bg-feedback-warning-foreground" },
  success: { bg: "bg-feedback-success-foreground/10", text: "text-feedback-success-foreground", bar: "bg-feedback-success-foreground" },
};

function StatCard({ icon: Icon, label, value, subValue, percent, color }: StatCardProps) {
  const c = colorMap[color];
  return (
    <div className="glass-panel rounded-xl p-3 animate-fade-in">
      <div className="flex items-center gap-2 mb-2">
        <div className={`w-7 h-7 rounded-lg ${c.bg} flex items-center justify-center`}>
          <Icon className={`h-3.5 w-3.5 ${c.text}`} />
        </div>
        <span className="text-xs text-content-subtle font-medium">{label}</span>
      </div>
      <p className="text-lg font-bold">{value}</p>
      {subValue && <p className="text-[10px] text-content-subtle">{subValue}</p>}
      {percent !== undefined && (
        <div className="mt-2 h-1.5 rounded-full bg-surface-background-subtle overflow-hidden">
          <div
            className={`h-full rounded-full ${c.bar} transition-all duration-500 bar-fill`}
            style={{ '--bar-width': `${Math.min(percent, 100)}%` } as React.CSSProperties}
          />
        </div>
      )}
    </div>
  );
}

function formatBytes(bytes: number) {
  if (!bytes) return "0 B";
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(0)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

function formatCpuCapacity(cpuPhysical?: number, cpuLogical?: number) {
  if (cpuPhysical && cpuLogical) {
    return `${cpuPhysical} cores • ${cpuLogical} vCPU`;
  }
  if (cpuLogical) {
    return `${cpuLogical} vCPU`;
  }
  return undefined;
}

interface SystemStatsGridProps {
  stats: SystemStatsData | undefined;
  isLoading: boolean;
  containersRunning?: number;
  containersTotal?: number;
}

const SystemStatsGrid = ({ stats, isLoading, containersRunning = 0, containersTotal = 0 }: SystemStatsGridProps) => {
  if (isLoading || !stats) {
    return (
      <div className="grid grid-cols-2 gap-3 mb-5">
        {[...Array(4)].map((_, i) => (
          <div key={i} className="glass-panel rounded-xl p-3 h-24 animate-pulse" />
        ))}
      </div>
    );
  }

  return (
    <div className="grid grid-cols-2 gap-3 mb-5">
      <StatCard
        icon={Cpu}
        label="CPU"
        value={formatPercent(stats.cpuPercent, 1)}
        subValue={formatCpuCapacity(stats.cpuPhysical, stats.cpuLogical)}
        percent={stats.cpuPercent}
        color="primary"
      />
      <StatCard
        icon={MemoryStick}
        label="Memory"
        value={formatPercent(stats.memoryPercent, 1)}
        subValue={`${formatBytes(stats.memoryUsed)} / ${formatBytes(stats.memoryTotal)}`}
        percent={stats.memoryPercent}
        color="info"
      />
      <StatCard
        icon={HardDrive}
        label="Disk"
        value={formatPercent(stats.diskPercent, 1)}
        subValue={`${formatBytes(stats.diskUsed)} / ${formatBytes(stats.diskTotal)}`}
        percent={stats.diskPercent}
        color="warning"
      />
      <StatCard
        icon={Box}
        label="Containers"
        value={`${containersRunning}`}
        subValue={`of ${containersTotal} total`}
        percent={containersTotal ? (containersRunning / containersTotal) * 100 : 0}
        color="success"
      />
    </div>
  );
};

export default SystemStatsGrid;
