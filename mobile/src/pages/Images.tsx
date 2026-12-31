import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Download,
  FileCheck2,
  FileText,
  HardDrive,
  History,
  Loader2,
  Plus,
  RefreshCcw,
  Shield,
  ShieldCheck,
  SkipForward,
  Trash2,
} from "lucide-react";
import { toast } from "@/lib/notifications";

import { ScanResultPanel } from "@/features/scanner/components/ScanResultPanel";
import { downloadSBOM } from "@/features/scanner/api";
import { useCancelScan, useGenerateSBOM, useLatestScanResult, useSBOMJob, useSBOMedImages, useScanJob, useScannedImages, useScannerConfig, useStartBulkScan, useStartScan } from "@/features/scanner/hooks";
import type { BulkScanJob, SBOMFormat, ScanResult, ScannerType } from "@/features/scanner/types";
import { downloadSbomArtifact, getSeverityClass } from "@/features/scanner/utils";
import { formatScanProgress } from "@/features/scanner/progress";
import { ApiError } from "@/lib/api-client";
import { Button } from "@/design-system/components/Button";
import { Dialog } from "@/design-system/components/Dialog";
import { Input } from "@/design-system/components/Input";

import { ProgressBar } from "@/design-system/components/ProgressBar";
import { Select } from "@/design-system/components/Select";
import { apiClient, buildApiUrl, buildAuthHeaders } from "@/lib/api-client";
import { normalizeHostNames } from "@/lib/hosts";

interface DockerImage {
  id: string;
  repo_tags: string[];
  repo_digests?: string[];
  size: number;
  virtual_size?: number;
  created: number;
  labels?: Record<string, string> | null;
  host: string;
}

interface HostError {
  host: string;
  message?: string;
  error?: string;
}

interface ImagesResponse {
  images: DockerImage[];
  hosts: Array<string | { name?: string; Name?: string; host?: string; Host?: string }>;
  readOnly: boolean;
  hostErrors?: HostError[];
}

interface PullProgress {
  status: string;
  id?: string;
  progress?: string;
  progressDetail?: { current?: number; total?: number };
  error?: string;
}

function getErrorStatus(error: unknown): number | null {
  if (!error || typeof error !== "object" || !("status" in error)) {
    return null;
  }

  const status = (error as { status?: unknown }).status;
  return typeof status === "number" ? status : null;
}

function formatSize(bytes: number) {
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function getImageDisplayName(image: DockerImage) {
  if (image.repo_tags && image.repo_tags.length > 0) {
    return image.repo_tags[0];
  }
  return image.id.replace("sha256:", "").slice(0, 12);
}

function ScannerSelectField({ value, onChange }: { value: ScannerType; onChange: (value: ScannerType) => void }) {
  return (
    <div className="space-y-2">
      <label>Scanner</label>
      <Select value={value} onValueChange={(next) => onChange(next as ScannerType)} aria-label="Scanner" size="large">
          <Select.Item value="grype">Grype</Select.Item>
          <Select.Item value="trivy">Trivy</Select.Item>

      </Select>
    </div>
  );
}

function ScanImageDialog({
  image,
  open,
  onOpenChange,
}: {
  image: DockerImage | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const { data: scannerConfig } = useScannerConfig();
  const navigate = useNavigate();
  const startScanMutation = useStartScan();
  const cancelScanMutation = useCancelScan();
  const [scanner, setScanner] = useState<ScannerType>("grype");
  const [jobId, setJobId] = useState<string | null>(null);
  const [started, setStarted] = useState(false);
  const [rescanBlocked, setRescanBlocked] = useState(false);
  const { data: jobData } = useScanJob(jobId, started);

  useEffect(() => {
    if (open && scannerConfig?.defaultScanner) {
      setScanner(scannerConfig.defaultScanner);
    }
  }, [open, scannerConfig?.defaultScanner]);

  const job = jobData?.job;
  const isScanning = job && !["complete", "failed", "cancelled"].includes(job.status);
  const isComplete = job?.status === "complete";
  const isFailed = job?.status === "failed" || job?.status === "cancelled";

  const toastFiredRef = useRef(false);
  useEffect(() => { toastFiredRef.current = false; }, [jobId]);
  useEffect(() => {
    if (!isComplete || !job?.result || toastFiredRef.current) return;
    toastFiredRef.current = true;

    const { critical, high } = job.result.summary;
    if (critical > 0) {
      toast.error(`Scan complete: ${critical} critical vulnerabilit${critical === 1 ? "y" : "ies"} found`);
    } else if (high > 0) {
      toast.warning(`Scan complete: ${high} high vulnerabilit${high === 1 ? "y" : "ies"} found`);
    } else {
      toast.success("Scan complete: No critical or high vulnerabilities found");
    }

    if (image) {
      queryClient.invalidateQueries({
        queryKey: ["mobile-latest-scan-result", getImageDisplayName(image), image.host],
      });
    }
  }, [isComplete, job?.result, image, queryClient]);

  const handleStart = async () => {
    if (!image) return;
    try {
      const newJob = await startScanMutation.mutateAsync({
        imageRef: getImageDisplayName(image),
        host: image.host,
        scanner,
      });
      setJobId(newJob.id);
      setStarted(true);
    } catch (err) {
      if (getErrorStatus(err) === 409) {
        setRescanBlocked(true);
        return;
      }
      toast.error("Failed to start scan", {
        description: err instanceof Error ? err.message : "Unknown error",
      });
    }
  };

  const handleCancel = () => {
    if (jobId) {
      cancelScanMutation.mutate(jobId);
    }
  };

  const handleClose = (nextOpen: boolean) => {
    if (!nextOpen) {
      setJobId(null);
      setStarted(false);
      setRescanBlocked(false);
    }
    onOpenChange(nextOpen);
  };

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <Dialog.Popup className="max-w-lg max-h-[85vh] overflow-auto">
        <div>
          <Dialog.Title>Vulnerability Scan</Dialog.Title><Dialog.Close />
        </div>
        {rescanBlocked ? (
          <div className="space-y-4">
            <div className="flex items-center gap-3 rounded-xl bg-surface-background-subtle p-4">
              <ShieldCheck className="h-5 w-5 text-feedback-success-foreground shrink-0" />
              <div>
                <p className="font-medium text-sm">Already scanned</p>
                <p className="text-xs text-content-subtle">
                  This image hasn't changed since the last scan. Pull a new version to rescan.
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <Button appearance="secondary" onClick={() => handleClose(false)}>Close</Button>
              <Button className="gap-1.5" onClick={() => { handleClose(false); navigate("/scan-history"); }}>
                <History className="h-3.5 w-3.5" />
                View History
              </Button>
            </div>
          </div>
        ) : image && !started ? (
          <div className="space-y-4">
            <div className="rounded-xl bg-surface-background-subtle/70 p-3">
              <p className="text-sm font-semibold break-all">{getImageDisplayName(image)}</p>
              <p className="mt-1 text-xs text-content-subtle">{image.host}</p>
            </div>
            <ScannerSelectField value={scanner} onChange={setScanner} />
            <div className="flex justify-end gap-2">
              <Button appearance="secondary" onClick={() => handleClose(false)}>
                Cancel
              </Button>
              <Button onClick={handleStart} disabled={startScanMutation.isPending}>
                {startScanMutation.isPending ? "Starting..." : "Start Scan"}
              </Button>
            </div>
          </div>
        ) : null}

        {isScanning && job ? (
          <div className="space-y-4">
            <div className="rounded-xl bg-surface-background-subtle/70 p-4">
              {(() => {
                const formatted = formatScanProgress(job);
                return (
                  <>
                    <p className="font-medium">{formatted.label}</p>
                    {formatted.detail ? (
                      <p className="mt-1 text-xs text-content-subtle">{formatted.detail}</p>
                    ) : null}
                  </>
                );
              })()}
            </div>
            <div className="flex justify-end gap-2">
              <Button appearance="secondary" onClick={handleCancel}>Cancel Scan</Button>
            </div>
          </div>
        ) : null}

        {isFailed && job ? (
          <div className="space-y-4">
            <div className="rounded-xl bg-feedback-danger-foreground/10 px-4 py-3 text-sm text-feedback-danger-foreground">
              <p className="font-medium">Scan failed</p>
              <p className="mt-1 text-xs">{job.error || "An unknown error occurred"}</p>
            </div>
            <div className="flex justify-end gap-2">
              <Button appearance="secondary" onClick={() => handleClose(false)}>Close</Button>
              <Button onClick={() => { setStarted(false); setJobId(null); }}>Retry</Button>
            </div>
          </div>
        ) : null}

        {isComplete && job?.result ? (
          <div className="space-y-4">
            <ScanResultPanel result={job.result} />
            <div className="flex justify-end">
              <Button appearance="secondary" onClick={() => handleClose(false)}>Close</Button>
            </div>
          </div>
        ) : null}
      </Dialog.Popup>
    </Dialog>
  );
}

function BulkScanDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const queryClient = useQueryClient();
  const { data: scannerConfig } = useScannerConfig();
  const startBulkScanMutation = useStartBulkScan();
  const cancelScanMutation = useCancelScan();
  const [scanner, setScanner] = useState<ScannerType>("grype");
  const [jobId, setJobId] = useState<string | null>(null);
  const [started, setStarted] = useState(false);
  const [selectedResult, setSelectedResult] = useState<ScanResult | null>(null);
  const { data: jobData } = useScanJob(jobId, started);

  useEffect(() => {
    if (open && scannerConfig?.defaultScanner) {
      setScanner(scannerConfig.defaultScanner);
    }
  }, [open, scannerConfig?.defaultScanner]);

  const bulkJob = jobData?.bulkJob;
  const isScanning = bulkJob && !["complete", "failed", "cancelled"].includes(bulkJob.status);
  const progress = bulkJob
    ? ((bulkJob.completed + bulkJob.failed) / Math.max(bulkJob.total_images, 1)) * 100
    : 0;

  const handleStart = async () => {
    try {
      const job = await startBulkScanMutation.mutateAsync({ scanner });
      setJobId(job.id);
      setStarted(true);
      setSelectedResult(null);
    } catch (err) {
      toast.error("Failed to start bulk scan", {
        description: err instanceof Error ? err.message : "Unknown error",
      });
    }
  };

  const handleClose = (nextOpen: boolean) => {
    if (!nextOpen) {
      setJobId(null);
      setStarted(false);
      setSelectedResult(null);
    }
    onOpenChange(nextOpen);
  };

  const aggregate = useMemo(() => {
    const empty = {
      critical: 0,
      high: 0,
      medium: 0,
      low: 0,
      negligible: 0,
      unknown: 0,
      total: 0,
    };

    if (!bulkJob) return empty;

    for (const job of bulkJob.jobs) {
      if (!job.result) continue;
      empty.critical += job.result.summary.critical;
      empty.high += job.result.summary.high;
      empty.medium += job.result.summary.medium;
      empty.low += job.result.summary.low;
      empty.negligible += job.result.summary.negligible;
      empty.unknown += job.result.summary.unknown;
      empty.total += job.result.summary.total;
    }

    return empty;
  }, [bulkJob]);

  const bulkToastFiredRef = useRef(false);
  useEffect(() => { bulkToastFiredRef.current = false; }, [jobId]);
  useEffect(() => {
    if (bulkJob?.status !== "complete" || bulkToastFiredRef.current) return;
    bulkToastFiredRef.current = true;

    const { critical, high, total } = aggregate;
    if (critical > 0) {
      toast.error(`Bulk scan complete: ${critical} critical vulnerabilit${critical === 1 ? "y" : "ies"} across ${bulkJob.total_images} images`);
    } else if (high > 0) {
      toast.warning(`Bulk scan complete: ${high} high vulnerabilit${high === 1 ? "y" : "ies"} across ${bulkJob.total_images} images`);
    } else if (total > 0) {
      toast.warning(`Bulk scan complete: ${total} total vulnerabilit${total === 1 ? "y" : "ies"} (no critical or high)`);
    } else {
      toast.success(`Bulk scan complete: No vulnerabilities found across ${bulkJob.total_images} images`);
    }

    queryClient.invalidateQueries({ queryKey: ["mobile-latest-scan-result"] });
  }, [bulkJob?.status, bulkJob?.total_images, aggregate, queryClient]);

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <Dialog.Popup className="max-w-lg max-h-[85vh] overflow-auto">
        <div>
          <Dialog.Title>Bulk Vulnerability Scan</Dialog.Title><Dialog.Close />
        </div>

        {!started ? (
          <div className="space-y-4">
            <ScannerSelectField value={scanner} onChange={setScanner} />
            <div className="flex justify-end gap-2">
              <Button appearance="secondary" onClick={() => handleClose(false)}>Cancel</Button>
              <Button onClick={handleStart} disabled={startBulkScanMutation.isPending}>
                {startBulkScanMutation.isPending ? "Starting..." : "Scan All Images"}
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            {bulkJob && (
              <div className="rounded-xl bg-surface-background-subtle/70 p-4">
                <div className="flex items-center justify-between text-sm">
                  <span>Progress</span>
                  <span>{bulkJob.completed + bulkJob.failed}/{bulkJob.total_images}</span>
                </div>
                <ProgressBar aria-label="Progress" valueLabel={false} className="mt-3 h-2" value={progress} />
              </div>
            )}

            {bulkJob?.status === "complete" && (
              <div className="rounded-xl border border-surface-border/60 p-4">
                <p className="font-medium">Bulk scan complete</p>
                <p className="mt-1 text-xs text-content-subtle">
                  {bulkJob.total_images} images processed, {aggregate.total} vulnerabilities found.
                </p>
                {bulkJob.jobs.filter((j) => j.error?.includes("image_unchanged")).length > 0 && (
                  <div className="flex items-center gap-2 mt-3 rounded-md bg-surface-background-subtle p-2 text-xs text-content-subtle">
                    <SkipForward className="h-4 w-4 shrink-0" />
                    {bulkJob.jobs.filter((j) => j.error?.includes("image_unchanged")).length} images skipped (unchanged since last scan)
                  </div>
                )}
              </div>
            )}

            {bulkJob && bulkJob.jobs.length > 0 && (
              <div className="space-y-2 max-h-72 overflow-y-auto">
                {bulkJob.jobs.map((job) => (
                  <div key={job.id} className="rounded-xl border border-surface-border/60 p-3">
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-medium break-all">{job.image_ref}</p>
                        <p className="mt-1 text-xs text-content-subtle">{job.host}</p>
                      </div>
                      <div className="flex items-center gap-2">
                        {job.status === "complete" && job.result ? (
                          <>
                            <span className="rounded-full bg-surface-background-subtle px-2 py-1 text-[10px] font-medium">
                              {job.result.summary.total} vulns
                            </span>
                            <Button appearance="ghost" size="default" onClick={() => setSelectedResult(job.result ?? null)}>
                              View
                            </Button>
                          </>
                        ) : job.status === "failed" && job.error?.includes("image_unchanged") ? (
                          <span className="rounded-full bg-surface-background-subtle px-2 py-1 text-[10px] font-medium text-content-subtle">Skipped</span>
                        ) : job.status === "failed" ? (
                          <span className="rounded-full bg-feedback-danger-foreground/15 px-2 py-1 text-[10px] font-medium text-feedback-danger-foreground">Failed</span>
                        ) : job.status === "cancelled" ? (
                          <span className="rounded-full bg-surface-background-subtle px-2 py-1 text-[10px] font-medium text-content-subtle">Cancelled</span>
                        ) : (
                          <Loader2 className="h-4 w-4 animate-spin text-action-primary-background" />
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {selectedResult && (
              <div className="rounded-xl border border-surface-border/60 p-4">
                <ScanResultPanel result={selectedResult} />
              </div>
            )}

            <div className="flex justify-end gap-2">
              {isScanning && bulkJob && (
                <Button appearance="secondary" onClick={() => cancelScanMutation.mutate(bulkJob.id)}>
                  Cancel
                </Button>
              )}
              {(bulkJob?.status === "complete" || bulkJob?.status === "failed" || bulkJob?.status === "cancelled") && (
                <Button appearance="secondary" onClick={() => handleClose(false)}>Close</Button>
              )}
            </div>
          </div>
        )}
      </Dialog.Popup>
    </Dialog>
  );
}

function SbomDialog({ image, open, onOpenChange }: { image: DockerImage | null; open: boolean; onOpenChange: (open: boolean) => void }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const generateSbomMutation = useGenerateSBOM();
  const [format, setFormat] = useState<SBOMFormat>("spdx-json");
  const [jobId, setJobId] = useState<string | null>(null);
  const [started, setStarted] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [regenBlocked, setRegenBlocked] = useState(false);
  const { data: job } = useSBOMJob(jobId, started);

  const toastFiredRef = useRef(false);
  useEffect(() => { toastFiredRef.current = false; }, [jobId]);
  useEffect(() => {
    if (job?.status !== "complete" || toastFiredRef.current) return;
    toastFiredRef.current = true;
    toast.success("SBOM generated and saved to history");
    queryClient.invalidateQueries({ queryKey: ["mobile-sbomed-images"] });
    queryClient.invalidateQueries({ queryKey: ["mobile-sbom-history"] });
  }, [job?.status, queryClient]);

  const handleGenerate = async () => {
    if (!image) return;
    try {
      const created = await generateSbomMutation.mutateAsync({
        imageRef: getImageDisplayName(image),
        host: image.host,
        format,
      });
      setJobId(created.id);
      setStarted(true);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setRegenBlocked(true);
        return;
      }
      toast.error("Failed to start SBOM generation", {
        description: err instanceof Error ? err.message : "Unknown error",
      });
    }
  };

  const handleDownload = async () => {
    if (!jobId || !image) return;

    try {
      setDownloading(true);
      const blob = await downloadSBOM(jobId);
      await downloadSbomArtifact(blob, getImageDisplayName(image), format);
    } catch (err) {
      toast.error("Failed to download SBOM", {
        description: err instanceof Error ? err.message : "Unknown error",
      });
    } finally {
      setDownloading(false);
    }
  };

  const handleClose = (nextOpen: boolean) => {
    if (!nextOpen) {
      setJobId(null);
      setStarted(false);
      setDownloading(false);
      setRegenBlocked(false);
    }
    onOpenChange(nextOpen);
  };

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <Dialog.Popup className="max-w-lg">
        <div>
          <Dialog.Title>Generate SBOM</Dialog.Title><Dialog.Close />
        </div>

        {regenBlocked ? (
          <div className="space-y-4">
            <div className="flex items-center gap-3 rounded-xl bg-surface-background-subtle p-4">
              <FileCheck2 className="h-5 w-5 text-feedback-success-foreground shrink-0" />
              <div>
                <p className="font-medium text-sm">Already generated</p>
                <p className="text-xs text-content-subtle">
                  This image hasn't changed since the last SBOM was generated.
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <Button appearance="secondary" onClick={() => handleClose(false)}>Close</Button>
              <Button className="gap-1.5" onClick={() => { handleClose(false); navigate("/sbom-history"); }}>
                <History className="h-3.5 w-3.5" />
                View History
              </Button>
            </div>
          </div>
        ) : image && !started ? (
          <div className="space-y-4">
            <div className="rounded-xl bg-surface-background-subtle/70 p-3">
              <p className="text-sm font-semibold break-all">{getImageDisplayName(image)}</p>
              <p className="mt-1 text-xs text-content-subtle">{image.host}</p>
            </div>
            <div className="space-y-2">
              <label>Format</label>
              <Select value={format} onValueChange={(value) => setFormat(value as SBOMFormat)} aria-label="Format" size="large">
                  <Select.Item value="spdx-json">SPDX JSON</Select.Item>
                  <Select.Item value="cyclonedx-json">CycloneDX JSON</Select.Item>

              </Select>
            </div>
            <div className="flex justify-end gap-2">
              <Button appearance="secondary" onClick={() => handleClose(false)}>Cancel</Button>
              <Button onClick={handleGenerate} disabled={generateSbomMutation.isPending}>
                {generateSbomMutation.isPending ? "Starting..." : "Generate"}
              </Button>
            </div>
          </div>
        ) : null}

        {job && !["complete", "failed", "cancelled", "expired"].includes(job.status) ? (
          <div className="rounded-xl bg-surface-background-subtle/70 p-4">
            {(() => {
              const formatted = formatScanProgress(job);
              return (
                <>
                  <p className="font-medium">{formatted.label || "Generating SBOM..."}</p>
                  <p className="mt-1 text-xs text-content-subtle">
                    {formatted.detail || "This may take a minute for larger images."}
                  </p>
                </>
              );
            })()}
          </div>
        ) : null}

        {job?.status === "complete" ? (
          <div className="space-y-4">
            <div className="rounded-xl bg-feedback-success-foreground/10 px-4 py-3 text-sm text-feedback-success-foreground">
              SBOM generated successfully.
            </div>
            <div className="flex justify-end gap-2">
              <Button appearance="secondary" onClick={() => handleClose(false)}>Close</Button>
              <Button onClick={handleDownload} disabled={downloading}>
                {downloading ? "Downloading..." : "Download SBOM"}
              </Button>
            </div>
          </div>
        ) : null}

        {(job?.status === "failed" || job?.status === "cancelled") && (
          <div className="space-y-4">
            <div className="rounded-xl bg-feedback-danger-foreground/10 px-4 py-3 text-sm text-feedback-danger-foreground">
              <p className="font-medium">SBOM generation failed</p>
              <p className="mt-1 text-xs">{job.error || "An unknown error occurred"}</p>
            </div>
            <div className="flex justify-end gap-2">
              <Button appearance="secondary" onClick={() => handleClose(false)}>Close</Button>
              <Button onClick={() => { setStarted(false); setJobId(null); }}>Retry</Button>
            </div>
          </div>
        )}
      </Dialog.Popup>
    </Dialog>
  );
}

interface ImageCardProps {
  image: DockerImage;
  readOnly: boolean;
  isScanned: boolean;
  isSBOMed: boolean;
  onScan: (image: DockerImage) => void;
  onSbom: (image: DockerImage) => void;
  onDelete: (imageId: string, host?: string) => void;
  onViewHistory: () => void;
  onViewSBOMHistory: () => void;
}

function ImageCard({ image, readOnly, isScanned, isSBOMed, onScan, onSbom, onDelete, onViewHistory, onViewSBOMHistory }: ImageCardProps) {
  const imageRef = getImageDisplayName(image);
  const { data: latestScan } = useLatestScanResult(imageRef, image.host);

  const severityBadge = useMemo(() => {
    if (!latestScan) return null;
    const { critical, high, medium, low, total } = latestScan.summary;
    if (total === 0) return { label: "Clean", className: "bg-feedback-success-foreground/15 text-feedback-success-foreground" };
    if (critical > 0) return { label: `${critical} Critical`, className: getSeverityClass("Critical") };
    if (high > 0) return { label: `${high} High`, className: getSeverityClass("High") };
    if (medium > 0) return { label: `${medium} Medium`, className: getSeverityClass("Medium") };
    return { label: `${low} Low`, className: getSeverityClass("Low") };
  }, [latestScan]);

  return (
    <div className="glass-panel rounded-xl p-4 animate-fade-in">
      <div className="flex items-start gap-3">
        <div className="w-8 h-8 rounded-lg bg-surface-background-subtle flex items-center justify-center shrink-0">
          <HardDrive className="h-4 w-4 text-content-subtle" />
        </div>
        <div className="flex-1 min-w-0">
          <p className="font-semibold text-sm truncate">{imageRef}</p>
          <p className="text-xs text-content-subtle font-mono truncate">{image.id.slice(0, 12)}</p>
          <div className="flex items-center gap-3 mt-1 flex-wrap">
            <span className="text-xs text-content-subtle">{formatSize(image.size)}</span>
            {image.host && <span className="text-[10px] text-content-subtle">{image.host}</span>}
            {severityBadge && (
              <span className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${severityBadge.className}`}>
                {severityBadge.label}
              </span>
            )}
          </div>
          {!readOnly && (
            <div className="mt-3 flex flex-wrap gap-2">
              {isScanned ? (
                <Button appearance="secondary" size="default" className="gap-1.5 border-feedback-success-foreground/30 text-feedback-success-foreground bg-feedback-success-foreground/5 hover:bg-feedback-success-foreground/10 hover:text-feedback-success-foreground" onClick={onViewHistory}>
                  <ShieldCheck className="h-3.5 w-3.5 text-feedback-success-foreground" />
                  View Results
                </Button>
              ) : (
                <Button appearance="secondary" size="default" className="gap-1.5" onClick={() => onScan(image)}>
                  <Shield className="h-3.5 w-3.5" />
                  Scan
                </Button>
              )}
              {isSBOMed ? (
                <Button appearance="secondary" size="default" className="gap-1.5 border-feedback-success-foreground/30 text-feedback-success-foreground bg-feedback-success-foreground/5 hover:bg-feedback-success-foreground/10 hover:text-feedback-success-foreground" onClick={onViewSBOMHistory}>
                  <FileCheck2 className="h-3.5 w-3.5 text-feedback-success-foreground" />
                  View SBOM
                </Button>
              ) : (
                <Button appearance="secondary" size="default" className="gap-1.5" onClick={() => onSbom(image)}>
                  <FileText className="h-3.5 w-3.5" />
                  SBOM
                </Button>
              )}
              <Button appearance="ghost" size="default" className="gap-1.5 text-feedback-danger-foreground" onClick={() => onDelete(image.id, image.host)}>
                <Trash2 className="h-3.5 w-3.5" />
                Delete
              </Button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

const Images = () => {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { data, isLoading, error, isRefetching, refetch } = useQuery({
    queryKey: ["images"],
    queryFn: async () => apiClient<ImagesResponse>("/api/v1/images"),
  });
  const { data: scannedImagesData } = useScannedImages();
  const { data: sbomedImagesData } = useSBOMedImages();

  const scannedSet = useMemo(() => {
    const set = new Set<string>();
    for (const img of scannedImagesData ?? []) {
      set.add(`${img.image_ref}::${img.host}`);
    }
    return set;
  }, [scannedImagesData]);

  const sbomedSet = useMemo(() => {
    const set = new Set<string>();
    for (const img of sbomedImagesData ?? []) {
      set.add(`${img.image_ref}::${img.host}`);
    }
    return set;
  }, [sbomedImagesData]);

  const images = data?.images || [];
  const hosts = normalizeHostNames(data?.hosts || []);
  const readOnly = data?.readOnly ?? false;
  const hostErrors = data?.hostErrors;

  const [pullOpen, setPullOpen] = useState(false);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [scanImage, setScanImage] = useState<DockerImage | null>(null);
  const [sbomImage, setSbomImage] = useState<DockerImage | null>(null);
  const [imageName, setImageName] = useState("");
  const [selectedHost, setSelectedHost] = useState("");
  const [pulling, setPulling] = useState(false);
  const [pullLogs, setPullLogs] = useState<PullProgress[]>([]);
  const [pullPercent, setPullPercent] = useState(0);
  const [pullError, setPullError] = useState("");
  const scrollRef = useRef<HTMLDivElement>(null);

  const handlePull = useCallback(async () => {
    if (!imageName.trim() || !selectedHost) return;
    setPulling(true);
    setPullLogs([]);
    setPullError("");
    setPullPercent(0);

    try {
      const res = await fetch(
        buildApiUrl("/api/v1/images/pull", {
          host: selectedHost,
          image: imageName,
        }),
        {
          method: "POST",
          headers: buildAuthHeaders(),
        }
      );

      if (!res.ok) {
        setPullError(await res.text());
        setPulling(false);
        return;
      }

      const reader = res.body?.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      const layerProgress = new Map<string, { current: number; total: number }>();
      let streamFailed = false;
      let streamFailureMessage = "";

      while (reader) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() || "";

        for (const line of lines) {
          if (!line.trim()) continue;
          try {
            const progressEvent: PullProgress = JSON.parse(line);
            setPullLogs((previous) => [...previous.slice(-100), progressEvent]);

            if (progressEvent.error || progressEvent.status === "error") {
              streamFailed = true;
              streamFailureMessage = progressEvent.error || "Image pull failed";
              break;
            }

            if (progressEvent.id && progressEvent.progressDetail?.total) {
              layerProgress.set(progressEvent.id, {
                current: progressEvent.progressDetail.current || 0,
                total: progressEvent.progressDetail.total,
              });

              let totalCurrent = 0;
              let totalSize = 0;
              layerProgress.forEach(({ current, total }) => {
                totalCurrent += current;
                totalSize += total;
              });
              if (totalSize > 0) {
                setPullPercent(Math.round((totalCurrent / totalSize) * 100));
              }
            }

            if (progressEvent.status === "Pull complete" || progressEvent.status?.includes("Downloaded")) {
              setPullPercent(100);
            }

            if (scrollRef.current) {
              scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
            }
          } catch {
            // ignore non-json stream lines
          }
        }

        if (streamFailed) {
          break;
        }
      }

      if (streamFailed) {
        setPullError(streamFailureMessage);
        toast.error("Image pull failed", {
          description: streamFailureMessage,
        });
        setPulling(false);
        return;
      }

      toast.success("Image pulled successfully");
      qc.invalidateQueries({ queryKey: ["images"] });
      setPulling(false);
      setPullOpen(false);
    } catch (err) {
      setPullError(err instanceof Error ? err.message : "Pull failed");
      setPulling(false);
    }
  }, [imageName, qc, selectedHost]);

  const handleDelete = async (imageId: string, host?: string) => {
    if (!host) {
      toast.error("Unable to delete image", {
        description: "The backend requires a host for image removal.",
      });
      return;
    }

    try {
      await apiClient(`/api/v1/images/${encodeURIComponent(imageId)}?force=true&host=${encodeURIComponent(host)}`, {
        method: "DELETE",
      });
      toast.success("Image deleted successfully");
      qc.invalidateQueries({ queryKey: ["images"] });
    } catch (err) {
      toast.error("Failed to delete image", {
        description: err instanceof Error ? err.message : "Unknown error",
      });
    }
  };

  return (
    <div className="pt-4 px-4 max-w-2xl mx-auto">
      <div className="flex items-center justify-between mb-4 gap-2">
        <h1 className="text-xl font-bold">Images</h1>
        <div className="flex items-center gap-2">
          <Button appearance="ghost" size="large" className="h-8 w-8" onClick={() => refetch()} disabled={isRefetching}>
            <RefreshCcw className={`h-3.5 w-3.5 ${isRefetching ? "animate-spin" : ""}`} />
          </Button>
          {!readOnly && (
            <Button appearance="secondary" size="default" className="gap-1.5" onClick={() => setBulkOpen(true)}>
              <ShieldCheck className="h-3.5 w-3.5" />
              Scan All
            </Button>
          )}
          {!readOnly && (
            <Dialog
              open={pullOpen}
              onOpenChange={(open) => {
                setPullOpen(open);
                if (open && !selectedHost && hosts[0]) {
                  setSelectedHost(hosts[0]);
                }
              }}
            >
              <Dialog.Trigger render={<Button size="default" className="gap-1.5">
                  <Plus className="h-3.5 w-3.5" />
                  Pull
                </Button>} />
              <Dialog.Popup className="max-w-md">
                <div>
                  <Dialog.Title>Pull Image</Dialog.Title><Dialog.Close />
                </div>
                <div className="space-y-4">
                  <div className="space-y-2">
                    <label>Image name</label>
                    <Input
                      placeholder="nginx:latest"
                      value={imageName}
                      onChange={(e) => setImageName(e.target.value)}
                      disabled={pulling}
                    />
                  </div>

                  <div className="space-y-2">
                    <label>Target host</label>
                    <Select value={selectedHost} onValueChange={setSelectedHost} disabled={pulling || hosts.length === 0} aria-label="Select a host" size="large" placeholder="Select a host">
                        {hosts.map((hostName) => (
                          <Select.Item key={hostName} value={hostName}>
                            {hostName}
                          </Select.Item>
                        ))}

                    </Select>
                  </div>

                  {pulling && (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-content-subtle">Pulling...</span>
                        <span className="font-medium">{pullPercent}%</span>
                      </div>
                      <ProgressBar aria-label="Progress" valueLabel={false} value={pullPercent} className="h-2" />
                    </div>
                  )}

                  {pullLogs.length > 0 && (
                    <div
                      ref={scrollRef}
                      className="bg-surface-background-subtle rounded-lg p-3 h-40 overflow-y-auto font-mono text-[10px] leading-relaxed"
                    >
                      {pullLogs.map((log, index) => (
                        <div key={index} className="text-content-subtle">
                          {log.id && <span className="text-content-primary">{log.id}: </span>}
                          {log.status}
                          {log.progress && <span className="text-action-primary-background"> {log.progress}</span>}
                        </div>
                      ))}
                    </div>
                  )}

                  {pullError && (
                    <div className="text-sm text-feedback-danger-foreground bg-feedback-danger-foreground/10 rounded-lg px-3 py-2">
                      {pullError}
                    </div>
                  )}

                  <div className="flex gap-2 justify-end">
                    <Button appearance="secondary" onClick={() => setPullOpen(false)} disabled={pulling}>
                      {pulling ? "Close after pull" : "Cancel"}
                    </Button>
                    <Button onClick={handlePull} disabled={pulling || !imageName.trim() || !selectedHost}>
                      {pulling ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          Pulling...
                        </>
                      ) : (
                        <>
                          <Download className="h-3.5 w-3.5" />
                          Pull Image
                        </>
                      )}
                    </Button>
                  </div>
                </div>
              </Dialog.Popup>
            </Dialog>
          )}
        </div>
      </div>

      {isLoading && (
        <div className="flex items-center justify-center py-20">
          <Loader2 className="h-6 w-6 animate-spin text-action-primary-background" />
        </div>
      )}

      {error && (
        <div className="rounded-xl bg-feedback-danger-foreground/10 px-4 py-4 text-sm text-feedback-danger-foreground mb-4">
          <p className="font-medium">Failed to load images</p>
          <p className="text-xs mt-1">
            {error instanceof Error ? error.message : "Unknown error"}
          </p>
        </div>
      )}

      {hostErrors && hostErrors.length > 0 && (
        <div className="mb-4 rounded-xl bg-feedback-warning-foreground/10 px-3 py-2 text-xs text-feedback-warning-foreground">
          <p className="font-medium mb-1">Some hosts could not be reached:</p>
          {hostErrors.map((hostError) => (
            <p key={hostError.host}>{hostError.host}: {hostError.message || hostError.error || "Unknown error"}</p>
          ))}
        </div>
      )}

      {readOnly && (
        <div className="mb-4 rounded-xl bg-feedback-warning-foreground/10 px-3 py-2 text-xs text-feedback-warning-foreground">
          Server is in read-only mode. Pull, scan, SBOM, and delete actions are disabled.
        </div>
      )}

      <div className="space-y-3">
        {images.length === 0 && !isLoading && (
          <p className="text-center text-content-subtle text-sm py-10">No images found</p>
        )}
        {images.map((image) => (
          <ImageCard
            key={`${image.host}-${image.id}`}
            image={image}
            readOnly={readOnly}
            isScanned={scannedSet.has(`${getImageDisplayName(image)}::${image.host}`)}
            isSBOMed={sbomedSet.has(`${getImageDisplayName(image)}::${image.host}`)}
            onScan={setScanImage}
            onSbom={setSbomImage}
            onDelete={handleDelete}
            onViewHistory={() => navigate("/scan-history")}
            onViewSBOMHistory={() => navigate("/sbom-history")}
          />
        ))}
      </div>

      <ScanImageDialog image={scanImage} open={!!scanImage} onOpenChange={(open) => !open && setScanImage(null)} />
      <BulkScanDialog open={bulkOpen} onOpenChange={setBulkOpen} />
      <SbomDialog image={sbomImage} open={!!sbomImage} onOpenChange={(open) => !open && setSbomImage(null)} />
    </div>
  );
};

export default Images;
