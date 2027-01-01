import { Badge } from "@/design-system/components/Badge";
import type { SeveritySummary } from "../types";

const levels = [
  ["critical", "Critical", "red"],
  ["high", "High", "orange"],
  ["medium", "Medium", "amber"],
  ["low", "Low", "yellow"],
  ["negligible", "Negligible", "blue"],
  ["unknown", "Unknown", "neutral"],
] as const;

export function ScanResultsSummary({ summary }: { summary: SeveritySummary }) {
  const accounted = levels.reduce((sum, [key]) => sum + (summary[key] ?? 0), 0);
  if (summary.total === 0 && accounted === 0) {
    return <Badge color="green">No vulnerabilities</Badge>;
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-sm font-medium">{summary.total ?? accounted} total</span>
      {levels.map(([key, label, color]) => summary[key] > 0 && (
        <Badge key={key} color={color}>{summary[key]} {label}</Badge>
      ))}
      {summary.total > accounted && <Badge>{summary.total - accounted} Other</Badge>}
    </div>
  );
}
