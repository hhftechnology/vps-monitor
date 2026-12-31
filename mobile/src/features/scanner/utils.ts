import type { SBOMFormat, ScanResult, SeverityLevel } from "./types";

const severityOrder: Record<SeverityLevel, number> = {
  Critical: 0,
  High: 1,
  Medium: 2,
  Low: 3,
  Negligible: 4,
  Unknown: 5,
};

export function getSeverityClass(severity: SeverityLevel) {
  switch (severity) {
    case "Critical":
      return "bg-feedback-danger-foreground/15 text-feedback-danger-foreground";
    case "High":
      return "bg-feedback-danger-foreground/15 text-feedback-danger-foreground";
    case "Medium":
      return "bg-feedback-warning-foreground/15 text-feedback-warning-foreground";
    case "Low":
      return "bg-feedback-warning-foreground/15 text-feedback-warning-foreground";
    case "Negligible":
      return "bg-feedback-info-foreground/15 text-feedback-info-foreground";
    default:
      return "bg-surface-background-subtle text-content-subtle";
  }
}

export function sortVulnerabilities(result: ScanResult) {
  return [...result.vulnerabilities].sort((a, b) => {
    const severityDiff = severityOrder[a.severity] - severityOrder[b.severity];
    if (severityDiff !== 0) return severityDiff;
    const packageDiff = a.package.localeCompare(b.package);
    if (packageDiff !== 0) return packageDiff;
    return a.id.localeCompare(b.id);
  });
}

function sanitizeFileName(value: string) {
  return value.replace(/[/:]/g, "_");
}

async function shareOrDownloadBlob(blob: Blob, filename: string, title: string) {
  const file = typeof File !== "undefined" ? new File([blob], filename, { type: blob.type }) : null;

  if (
    file &&
    typeof navigator !== "undefined" &&
    "canShare" in navigator &&
    navigator.canShare({ files: [file] })
  ) {
    await navigator.share({ title, files: [file] });
    return;
  }

  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

export async function exportScanResult(result: ScanResult, format: "json" | "csv" | "markdown") {
  const baseName = `scan-${sanitizeFileName(result.image_ref)}`;

  if (format === "json") {
    await shareOrDownloadBlob(
      new Blob([JSON.stringify(result, null, 2)], { type: "application/json" }),
      `${baseName}.json`,
      "Scan result JSON"
    );
    return;
  }

  if (format === "csv") {
    const headers = ["CVE ID", "Severity", "Package", "Installed Version", "Fixed Version"];
    const rows = result.vulnerabilities.map((vulnerability) => [
      vulnerability.id,
      vulnerability.severity,
      vulnerability.package,
      vulnerability.installed_version,
      vulnerability.fixed_version || "",
    ]);
    const csv = [headers, ...rows]
      .map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(","))
      .join("\n");

    await shareOrDownloadBlob(new Blob([csv], { type: "text/csv" }), `${baseName}.csv`, "Scan result CSV");
    return;
  }

  const markdown = [
    "# Vulnerability Scan Report",
    "",
    `**Image:** ${result.image_ref}`,
    `**Host:** ${result.host}`,
    `**Scanner:** ${result.scanner}`,
    `**Duration:** ${(result.duration_ms / 1000).toFixed(1)}s`,
    `**Date:** ${new Date(result.completed_at * 1000).toLocaleString()}`,
    "",
    "## Summary",
    "",
    "| Severity | Count |",
    "|----------|-------|",
    `| Critical | ${result.summary.critical} |`,
    `| High | ${result.summary.high} |`,
    `| Medium | ${result.summary.medium} |`,
    `| Low | ${result.summary.low} |`,
    `| Negligible | ${result.summary.negligible} |`,
    `| Unknown | ${result.summary.unknown} |`,
    `| **Total** | **${result.summary.total}** |`,
    "",
    "## Vulnerabilities",
    "",
    "| CVE ID | Severity | Package | Installed | Fixed In |",
    "|--------|----------|---------|-----------|----------|",
    ...sortVulnerabilities(result).map(
      (vulnerability) =>
        `| ${vulnerability.id} | ${vulnerability.severity} | ${vulnerability.package} | ${vulnerability.installed_version} | ${vulnerability.fixed_version || "-"} |`
    ),
  ].join("\n");

  await shareOrDownloadBlob(
    new Blob([markdown], { type: "text/markdown" }),
    `${baseName}.md`,
    "Scan result markdown"
  );
}

export async function downloadSbomArtifact(blob: Blob, imageRef: string, format: SBOMFormat) {
  const extension = format === "spdx-json" ? "spdx.json" : "cyclonedx.json";
  await shareOrDownloadBlob(blob, `sbom-${sanitizeFileName(imageRef)}-${extension}`, "SBOM");
}
