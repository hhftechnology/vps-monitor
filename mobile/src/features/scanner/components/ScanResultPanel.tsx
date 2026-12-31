import { Download } from "lucide-react";

import { Button } from "@/design-system/components/Button";
import { ScanResultsSummary } from "./ScanResultsSummary";
import { toast } from "@/lib/notifications";
import type { ScanResult } from "../types";
import { exportScanResult, getSeverityClass, sortVulnerabilities } from "../utils";

interface ScanResultPanelProps {
  result: ScanResult;
}

export function ScanResultPanel({ result }: ScanResultPanelProps) {
  if (result.error) return <p role="alert" className="break-words">{result.error}</p>;
  const vulnerabilities = sortVulnerabilities(result);
  const download = async (format: "markdown" | "csv" | "json") => {
    try {
      await exportScanResult(result, format);
    } catch (error) {
      if (!(error instanceof Error && error.name === "AbortError")) {
        toast.error("Could not export scan results");
      }
    }
  };

  return (
    <div className="space-y-4">
      <ScanResultsSummary summary={result.summary} />

      <div className="flex flex-wrap gap-2">
        <Button appearance="secondary" size="default" className="gap-1.5" onClick={() => void download("markdown")}>
          <Download className="h-3.5 w-3.5" />
          Markdown
        </Button>
        <Button appearance="secondary" size="default" className="gap-1.5" onClick={() => void download("csv")}>
          <Download className="h-3.5 w-3.5" />
          CSV
        </Button>
        <Button appearance="secondary" size="default" className="gap-1.5" onClick={() => void download("json")}>
          <Download className="h-3.5 w-3.5" />
          JSON
        </Button>
      </div>

      {vulnerabilities.length === 0 && result.summary.total !== 0 ? (
        <p className="text-sm text-content-subtle">Individual findings are unavailable for this scan.</p>
      ) : vulnerabilities.length === 0 ? (
        <div className="rounded-xl bg-feedback-success-foreground/10 px-4 py-3 text-sm text-feedback-success-foreground">
          No vulnerabilities found in this image.
        </div>
      ) : (
        <div className="space-y-3">
          {vulnerabilities.map((vulnerability) => (
            <div key={`${vulnerability.id}-${vulnerability.package}`} className="rounded-xl border border-surface-border/60 p-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-medium text-sm break-all">{vulnerability.id}</p>
                  <p className="mt-1 text-xs text-content-subtle break-all">{vulnerability.package}</p>
                </div>
                <span className={`rounded-full px-2 py-1 text-xs font-medium ${getSeverityClass(vulnerability.severity)}`}>
                  {vulnerability.severity}
                </span>
              </div>
              <div className="mt-3 grid grid-cols-1 gap-2 text-xs text-content-subtle sm:grid-cols-2">
                <div>
                  Installed: <span className="text-content-primary">{vulnerability.installed_version}</span>
                </div>
                <div>
                  Fixed in: <span className="text-content-primary">{vulnerability.fixed_version || "-"}</span>
                </div>
              </div>
              {vulnerability.description && (
                <p className="mt-3 text-xs text-content-subtle">{vulnerability.description}</p>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
