import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Card } from "@/design-system/components/Card";
import { HistoryLoading, HistoryError } from "@/features/scanner/components/HistoryState";
import ConfirmDialog from "@/components/ConfirmDialog";
import { useContainers } from "@/hooks/use-containers";
import { toast } from "@/lib/notifications";
import type { SBOMResult } from "@/features/scanner/types";
import { format } from "date-fns";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  Search,
  Trash2,
  X,
} from "lucide-react";

import { Button } from "@/design-system/components/Button";
import { Badge } from "@/design-system/components/Badge";
import { Dialog } from "@/design-system/components/Dialog";
import { Input } from "@/design-system/components/Input";
import { Select } from "@/design-system/components/Select";
import { downloadSBOMHistoryFile } from "@/features/scanner/api";
import {
  useDeleteSBOMHistory,
  useSBOMedImages,
  useSBOMHistory,
  useSBOMHistoryDetail,
} from "@/features/scanner/hooks";
import { downloadSbomArtifact } from "@/features/scanner/utils";
import type { SBOMFormat, SBOMHistoryQueryParams } from "@/features/scanner/types";

type SBOMFormatFilter = SBOMFormat | "all" | "";

export default function SbomHistory() {
  const [params, setParams] = useState<SBOMHistoryQueryParams>({
    page: 1,
    page_size: 20,
    sort_by: "completed_at",
    sort_dir: "desc",
  });
  const [search] = useSearchParams();
  const [imageFilter, setImageFilter] = useState(search.get("image") ?? "");
  const [hostFilter, setHostFilter] = useState(search.get("host") ?? "");
  const [formatFilter, setFormatFilter] = useState<SBOMFormatFilter>("");
  const [selectedSBOMId, setSelectedSBOMId] = useState<string | null>(null);
  const [showFilters, setShowFilters] = useState(Boolean(imageFilter || hostFilter));

  const { data: historyData, isLoading, isError, refetch } = useSBOMHistory({
    ...params,
    image: imageFilter || undefined,
    host: hostFilter || undefined,
    format: formatFilter === "all" || formatFilter === "" ? undefined : formatFilter,
  });
  const { data: sbomedImages } = useSBOMedImages();
  const { data: detailResult, isLoading: isDetailLoading, isError: detailError, refetch: retryDetail } = useSBOMHistoryDetail(selectedSBOMId);
  const deleteMutation = useDeleteSBOMHistory();
  const [pending, setPending] = useState<SBOMResult | null>(null);
  const permissions = useContainers();
  const writable = !permissions.isError && permissions.data?.readOnly === false;

  const uniqueHosts = Array.from(new Set(sbomedImages?.map((img) => img.host) ?? []));
  const hasFilters = imageFilter || hostFilter || formatFilter;

  const clearFilters = () => {
    setImageFilter("");
    setHostFilter("");
    setFormatFilter("");
    setParams((prev) => ({ ...prev, page: 1 }));
  };

  return (
    <div className="space-y-4 px-4 py-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <FileText className="h-5 w-5 text-action-primary-background" />
          <h1 className="text-lg font-semibold">SBOM History</h1>
        </div>
        {historyData && (
          <span className="text-sm text-content-subtle">
            {historyData.total} SBOMs
          </span>
        )}
      </div>

      <Button
        appearance="secondary"
        size="default"
        className="w-full justify-between"
        aria-expanded={showFilters}
        onClick={() => setShowFilters(!showFilters)}
      >
        <span className="flex items-center gap-2">
          <Search className="h-3.5 w-3.5" />
          Filters
          {hasFilters && (
            <Badge className="px-1.5 py-0 text-xs">
              Active
            </Badge>
          )}
        </span>
        <ChevronDown className={`h-3.5 w-3.5 transition-transform ${showFilters ? "rotate-180" : ""}`} />
      </Button>

      {showFilters && (
        <div className="space-y-2 rounded-lg border bg-surface-background-primary p-3">
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-content-subtle" />
            <Input
              aria-label="Filter by image"
              placeholder="Filter by image..."
              value={imageFilter}
              onChange={(event) => {
                setImageFilter(event.target.value);
                setParams((prev) => ({ ...prev, page: 1 }));
              }}
              className="h-9 pl-8 text-sm"
            />
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <Select
              value={hostFilter || "all"}
              onValueChange={(value) => {
                setHostFilter(value === "all" ? "" : String(value));
                setParams((prev) => ({ ...prev, page: 1 }));
              }}
             aria-label="All hosts" size="large" placeholder="All hosts">
                <Select.Item value="all">All hosts</Select.Item>
                {uniqueHosts.map((host) => (
                  <Select.Item key={host} value={host}>
                    {host}
                  </Select.Item>
                ))}

            </Select>

            <Select
              value={formatFilter || "all"}
              onValueChange={(value) => {
                setFormatFilter(value === "all" ? "" : value as SBOMFormatFilter);
                setParams((prev) => ({ ...prev, page: 1 }));
              }}
             aria-label="All formats" size="large" placeholder="All formats">
                <Select.Item value="all">All formats</Select.Item>
                <Select.Item value="spdx-json">SPDX JSON</Select.Item>
                <Select.Item value="cyclonedx-json">CycloneDX JSON</Select.Item>

            </Select>
          </div>

          {hasFilters && (
            <Button appearance="ghost" size="default" className="w-full" onClick={clearFilters}>
              <X className="mr-1 h-3.5 w-3.5" />
              Clear filters
            </Button>
          )}
        </div>
      )}

      {isError && <HistoryError label="SBOM history" retry={refetch} />}
      {isLoading ? (
        <HistoryLoading label="SBOM history" />
      ) : !historyData?.results.length ? (
        !isError && (
          <div className="space-y-2 py-8 text-center text-sm text-content-subtle">
            {hasFilters ? (
              <>
                <p>No SBOMs match these filters.</p>
                {!showFilters && <Button appearance="secondary" onClick={clearFilters}>Clear filters</Button>}
              </>
            ) : (
              <p>No SBOM history found. Generate an SBOM from Images to see results here.</p>
            )}
          </div>
        )
      ) : (
        <div className="space-y-3">
          {historyData.results.map((result) => (
            <Card key={result.id}>
              <Button
                appearance="ghost"
                className="h-auto min-h-10 justify-start whitespace-normal px-0 text-left"
                onClick={() => setSelectedSBOMId(result.id)}
              >
                <span className="min-w-0 break-all font-mono text-sm underline underline-offset-4">
                  {result.image_ref}
                </span>
              </Button>
              <div className="flex flex-wrap items-center gap-2">
                <Badge className="max-w-full whitespace-normal break-all">{result.host}</Badge>
                <Badge>{result.format === "spdx-json" ? "SPDX" : "CycloneDX"}</Badge>
                <span className="text-sm">{result.component_count} components</span>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-content-subtle">
                <span>{format(new Date(result.completed_at * 1000), "MMM d, HH:mm")}</span>
                <span>{(result.duration_ms / 1000).toFixed(1)}s</span>
              </div>
              <div className="flex flex-wrap gap-2 pt-1">
                <Button
                  appearance="secondary"
                  size="large"
                  onClick={async () => {
                    try {
                      const blob = await downloadSBOMHistoryFile(result.id);
                      await downloadSbomArtifact(blob, result.image_ref, result.format);
                    } catch (error) {
                      if (!(error instanceof Error && error.name === "AbortError")) {
                        toast.error("Could not download the SBOM");
                      }
                    }
                  }}
                >
                  <Download className="size-4" />
                  Download
                </Button>
                {writable && (
                  <Button
                    appearance="ghost"
                    size="large"
                    className="text-feedback-danger-foreground"
                    disabled={deleteMutation.isPending}
                    onClick={() => setPending(result)}
                  >
                    <Trash2 className="size-4" />
                    Delete
                  </Button>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}

      {pending && writable && (
        <ConfirmDialog
          open
          destructive
          title="Delete this SBOM?"
          description={`Delete the report for ${pending.image_ref} on ${pending.host}? This cannot be undone.`}
          confirmLabel="Delete"
          onOpenChange={(open) => { if (!open) setPending(null); }}
          onConfirm={() => deleteMutation.mutate(pending.id, {
            onError: () => toast.error("Could not delete the SBOM"),
            onSuccess: () => toast.success("SBOM deleted"),
          })}
        />
      )}

      {historyData && historyData.total_pages > 1 && (
        <div className="flex items-center justify-between pt-2">
          <span className="text-sm text-content-subtle">
            {historyData.page} / {historyData.total_pages}
          </span>
          <div className="flex items-center gap-1">
            <Button
              appearance="secondary"
              size="default"
              aria-label="Previous page"
              disabled={historyData.page <= 1}
              onClick={() => setParams((prev) => ({ ...prev, page: (prev.page ?? 1) - 1 }))}
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <Button
              appearance="secondary"
              size="default"
              aria-label="Next page"
              disabled={historyData.page >= historyData.total_pages}
              onClick={() => setParams((prev) => ({ ...prev, page: (prev.page ?? 1) + 1 }))}
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        </div>
      )}

      <Dialog open={!!selectedSBOMId} onOpenChange={(open) => !open && setSelectedSBOMId(null)}>
        <Dialog.Popup>
          <div className="flex items-start justify-between gap-2">
            <Dialog.Title className="min-w-0 break-all text-sm">
              {detailResult ? (
                <span className="flex flex-wrap items-center gap-2">
                  <code className="text-xs">{detailResult.image_ref}</code>
                  <Badge className="max-w-full whitespace-normal break-all">{detailResult.host}</Badge>
                </span>
              ) : (
                "SBOM Details"
              )}
            </Dialog.Title><Dialog.Close />
          </div>

          <Dialog.Body>
            {detailError ? (
              <HistoryError label="SBOM details" retry={retryDetail} />
            ) : isDetailLoading ? (
              <HistoryLoading label="SBOM details" />
            ) : detailResult ? (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div>
                    <span className="text-content-subtle">Format:</span>{" "}
                    {detailResult.format === "spdx-json" ? "SPDX JSON" : "CycloneDX JSON"}
                  </div>
                  <div>
                    <span className="text-content-subtle">Duration:</span>{" "}
                    {(detailResult.duration_ms / 1000).toFixed(1)}s
                  </div>
                  <div className="col-span-2">
                    <span className="text-content-subtle">Completed:</span>{" "}
                    {format(new Date(detailResult.completed_at * 1000), "MMM d, yyyy HH:mm:ss")}
                  </div>
                </div>

                <div className="space-y-2">
                  {!detailResult.components?.length ? (
                    <div className="py-6 text-center text-sm text-content-subtle">
                      No components found
                    </div>
                  ) : (
                    detailResult.components.map((component, index) => (
                      <div key={`${component.name}-${component.version}-${index}`} className="rounded-lg border p-3">
                        <div className="flex items-start justify-between gap-2">
                          <p className="min-w-0 break-all text-sm font-medium">{component.name}</p>
                          <Badge className="text-xs">
                            {component.type || "unknown"}
                          </Badge>
                        </div>
                        <div className="mt-1 break-all text-sm text-content-subtle">
                          Version: {component.version || "-"}
                        </div>
                        <div className="mt-1 break-all font-mono text-sm text-content-subtle">
                          {component.purl || "-"}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            ) : null}
          </Dialog.Body>
        </Dialog.Popup>
      </Dialog>
    </div>
  );
}
