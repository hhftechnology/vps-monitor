import { useState } from "react";
import { format } from "date-fns";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  Loader2,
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
  const [imageFilter, setImageFilter] = useState("");
  const [hostFilter, setHostFilter] = useState("");
  const [formatFilter, setFormatFilter] = useState<SBOMFormatFilter>("");
  const [selectedSBOMId, setSelectedSBOMId] = useState<string | null>(null);
  const [showFilters, setShowFilters] = useState(false);

  const { data: historyData, isLoading } = useSBOMHistory({
    ...params,
    image: imageFilter || undefined,
    host: hostFilter || undefined,
    format: formatFilter === "all" || formatFilter === "" ? undefined : formatFilter,
  });
  const { data: sbomedImages } = useSBOMedImages();
  const { data: detailResult, isLoading: isDetailLoading } = useSBOMHistoryDetail(selectedSBOMId);
  const deleteMutation = useDeleteSBOMHistory();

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
          <span className="text-xs text-content-subtle">
            {historyData.total} SBOMs
          </span>
        )}
      </div>

      <Button
        appearance="secondary"
        size="default"
        className="w-full justify-between"
        onClick={() => setShowFilters(!showFilters)}
      >
        <span className="flex items-center gap-2">
          <Search className="h-3.5 w-3.5" />
          Filters
          {hasFilters && (
            <Badge className="px-1.5 py-0 text-[10px]">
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
              placeholder="Filter by image..."
              value={imageFilter}
              onChange={(event) => {
                setImageFilter(event.target.value);
                setParams((prev) => ({ ...prev, page: 1 }));
              }}
              className="h-9 pl-8 text-sm"
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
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
                setFormatFilter(value as SBOMFormatFilter);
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

      {isLoading ? (
        <div className="flex items-center justify-center py-12">
          <Loader2 className="h-6 w-6 animate-spin text-content-subtle" />
        </div>
      ) : !historyData?.results.length ? (
        <div className="py-12 text-center text-sm text-content-subtle">
          No SBOM history found
        </div>
      ) : (
        <div className="space-y-2">
          {historyData.results.map((result) => (
            <Button appearance="ghost"
              key={result.id}
              onClick={() => setSelectedSBOMId(result.id)}
              className="w-full space-y-2 rounded-xl border bg-surface-background-primary p-3 text-left transition-colors active:bg-surface-background-subtle/50"
            >
              <div className="flex items-start justify-between gap-2">
                <p className="flex-1 truncate font-mono text-xs leading-tight">
                  {result.image_ref}
                </p>
                <Badge className="shrink-0 text-[10px]">
                  {result.host}
                </Badge>
              </div>

              <div className="flex items-center gap-1.5 flex-wrap">
                <Badge className="px-1.5 py-0 text-[10px]">
                  {result.format === "spdx-json" ? "SPDX" : "CycloneDX"}
                </Badge>
                <Badge className="px-1.5 py-0 text-[10px]">
                  {result.component_count} components
                </Badge>
              </div>

              <div className="flex items-center justify-between text-[10px] text-content-subtle">
                <span>{format(new Date(result.completed_at * 1000), "MMM d, HH:mm")}</span>
                <span>{(result.duration_ms / 1000).toFixed(1)}s</span>
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <Button
                  appearance="secondary"
                  size="default"
                  className="gap-1.5"
                  onClick={async (event) => {
                    event.stopPropagation();
                    const blob = await downloadSBOMHistoryFile(result.id);
                    await downloadSbomArtifact(blob, result.image_ref, result.format);
                  }}
                >
                  <Download className="h-3.5 w-3.5" />
                  Download
                </Button>
                <Button
                  appearance="ghost"
                  size="default"
                  className="gap-1.5 text-feedback-danger-foreground"
                  disabled={deleteMutation.isPending}
                  onClick={(event) => {
                    event.stopPropagation();
                    if (confirm("Delete this SBOM result?")) {
                      deleteMutation.mutate(result.id);
                    }
                  }}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Delete
                </Button>
              </div>
            </Button>
          ))}
        </div>
      )}

      {historyData && historyData.total_pages > 1 && (
        <div className="flex items-center justify-between pt-2">
          <span className="text-xs text-content-subtle">
            {historyData.page} / {historyData.total_pages}
          </span>
          <div className="flex items-center gap-1">
            <Button
              appearance="secondary"
              size="default"
              disabled={historyData.page <= 1}
              onClick={() => setParams((prev) => ({ ...prev, page: (prev.page ?? 1) - 1 }))}
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <Button
              appearance="secondary"
              size="default"
              disabled={historyData.page >= historyData.total_pages}
              onClick={() => setParams((prev) => ({ ...prev, page: (prev.page ?? 1) + 1 }))}
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        </div>
      )}

      <Dialog open={!!selectedSBOMId} onOpenChange={(open) => !open && setSelectedSBOMId(null)}>
        <Dialog.Popup className="max-h-[85vh] max-w-[95vw] overflow-y-auto p-4">
          <div>
            <Dialog.Title className="text-sm">
              {detailResult ? (
                <span className="flex flex-wrap items-center gap-2">
                  <code className="text-xs">{detailResult.image_ref}</code>
                  <Badge className="text-[10px]">{detailResult.host}</Badge>
                </span>
              ) : (
                "SBOM Details"
              )}
            </Dialog.Title><Dialog.Close />
          </div>

          {isDetailLoading ? (
            <div className="flex items-center justify-center py-8">
              <Loader2 className="h-5 w-5 animate-spin text-content-subtle" />
            </div>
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
                  <div className="py-6 text-center text-xs text-content-subtle">
                    No components found
                  </div>
                ) : (
                  detailResult.components.map((component, index) => (
                    <div key={`${component.name}-${component.version}-${index}`} className="rounded-lg border p-3">
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-sm font-medium">{component.name}</p>
                        <Badge className="text-[10px]">
                          {component.type || "unknown"}
                        </Badge>
                      </div>
                      <div className="mt-1 text-xs text-content-subtle">
                        Version: {component.version || "-"}
                      </div>
                      <div className="mt-1 break-all font-mono text-[10px] text-content-subtle">
                        {component.purl || "-"}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          ) : null}
        </Dialog.Popup>
      </Dialog>
    </div>
  );
}
