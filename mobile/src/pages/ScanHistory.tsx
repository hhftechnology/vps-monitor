import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Card } from "@/design-system/components/Card";
import { HistoryLoading, HistoryError } from "@/features/scanner/components/HistoryState";
import { format } from "date-fns";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  History,
  Search,
  X,
} from "lucide-react";

import { Badge } from "@/design-system/components/Badge";
import { Button } from "@/design-system/components/Button";
import { Dialog } from "@/design-system/components/Dialog";
import { Input } from "@/design-system/components/Input";
import { Select } from "@/design-system/components/Select";
import { ScanResultPanel } from "@/features/scanner/components/ScanResultPanel";
import { useScanHistory, useScanHistoryDetail, useScannedImages } from "@/features/scanner/hooks";
import { ScanResultsSummary } from "@/features/scanner/components/ScanResultsSummary";
import type { HistoryQueryParams, SeverityLevel } from "@/features/scanner/types";

export default function ScanHistory() {
  const [params, setParams] = useState<HistoryQueryParams>({
    page: 1,
    page_size: 20,
    sort_by: "completed_at",
    sort_dir: "desc",
  });
  const [search] = useSearchParams();
  const [imageFilter, setImageFilter] = useState(search.get("image") ?? "");
  const [hostFilter, setHostFilter] = useState(search.get("host") ?? "");
  const [severityFilter, setSeverityFilter] = useState("");
  const [selectedScanId, setSelectedScanId] = useState<string | null>(null);
  const [showFilters, setShowFilters] = useState(Boolean(imageFilter || hostFilter));

  const { data: historyData, isLoading, isError, refetch } = useScanHistory({
    ...params,
    image: imageFilter || undefined,
    host: hostFilter || undefined,
    min_severity: (severityFilter as SeverityLevel) || undefined,
  });
  const { data: scannedImages } = useScannedImages();
  const { data: detailResult, isLoading: isDetailLoading, isError: detailError, refetch: retryDetail } = useScanHistoryDetail(selectedScanId);

  const uniqueHosts = Array.from(
    new Set(scannedImages?.map((img) => img.host) ?? [])
  );

  const hasFilters = imageFilter || hostFilter || severityFilter;

  const clearFilters = () => {
    setImageFilter("");
    setHostFilter("");
    setSeverityFilter("");
    setParams((prev) => ({ ...prev, page: 1 }));
  };

  return (
    <div className="px-4 py-4 space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <History className="h-5 w-5 text-action-primary-background" />
          <h1 className="text-lg font-semibold">Scan History</h1>
        </div>
        {historyData && (
          <span className="text-sm text-content-subtle">
            {historyData.total} scans
          </span>
        )}
      </div>

      {/* Filter toggle */}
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
            <Badge className="text-xs px-1.5 py-0">
              Active
            </Badge>
          )}
        </span>
        <ChevronDown className={`h-3.5 w-3.5 transition-transform ${showFilters ? "rotate-180" : ""}`} />
      </Button>

      {/* Filters */}
      {showFilters && (
        <div className="space-y-2 rounded-lg border p-3 bg-surface-background-primary">
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-content-subtle" />
            <Input
              aria-label="Filter by image"
              placeholder="Filter by image..."
              value={imageFilter}
              onChange={(e) => {
                setImageFilter(e.target.value);
                setParams((prev) => ({ ...prev, page: 1 }));
              }}
              className="pl-8 h-9 text-sm"
            />
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <Select value={hostFilter || "all"} onValueChange={(v) => {
              setHostFilter(v === "all" ? "" : String(v));
              setParams((prev) => ({ ...prev, page: 1 }));
            }} aria-label="All hosts" size="large" placeholder="All hosts">
                <Select.Item value="all">All hosts</Select.Item>
                {uniqueHosts.map((host) => (
                  <Select.Item key={host} value={host}>{host}</Select.Item>
                ))}

            </Select>

            <Select value={severityFilter || "all"} onValueChange={(v) => {
              setSeverityFilter(v === "all" ? "" : String(v));
              setParams((prev) => ({ ...prev, page: 1 }));
            }} aria-label="Any severity" size="large" placeholder="Any severity">
                <Select.Item value="all">Any severity</Select.Item>
                <Select.Item value="Critical">Critical</Select.Item>
                <Select.Item value="High">High+</Select.Item>
                <Select.Item value="Medium">Medium+</Select.Item>
                <Select.Item value="Low">Low+</Select.Item>

            </Select>
          </div>

          {hasFilters && (
            <Button appearance="ghost" size="default" className="w-full" onClick={clearFilters}>
              <X className="h-3.5 w-3.5 mr-1" />
              Clear filters
            </Button>
          )}
        </div>
      )}

      {/* Results */}
      {isError && <HistoryError label="scan history" retry={refetch} />}
      {isLoading ? (
        <HistoryLoading label="scan history" />
      ) : !historyData?.results.length ? (
        !isError && (
          <div className="space-y-2 py-8 text-center text-sm text-content-subtle">
            {hasFilters ? (
              <>
                <p>No scans match these filters.</p>
                {!showFilters && <Button appearance="secondary" onClick={clearFilters}>Clear filters</Button>}
              </>
            ) : (
              <p>No scan history found. Scan an image to see results here.</p>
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
                onClick={() => setSelectedScanId(result.id)}
              >
                <span className="min-w-0 break-all font-mono text-sm underline underline-offset-4">
                  {result.image_ref}
                </span>
              </Button>
              <div className="flex flex-wrap items-center gap-2">
                <Badge className="max-w-full whitespace-normal break-all">{result.host}</Badge>
                <span className="text-sm capitalize">{result.scanner}</span>
              </div>
              {result.error ? <p className="text-feedback-danger-foreground">Scan failed</p> : (
                <ScanResultsSummary summary={result.summary} />
              )}
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-content-subtle">
                <span>{format(new Date(result.completed_at * 1000), "MMM d, HH:mm")}</span>
                <span>{(result.duration_ms / 1000).toFixed(1)}s</span>
              </div>
            </Card>
          ))}
        </div>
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

      {/* Detail Dialog */}
      <Dialog open={!!selectedScanId} onOpenChange={(open) => !open && setSelectedScanId(null)}>
        <Dialog.Popup>
          <div className="flex items-start justify-between gap-2">
            <Dialog.Title className="min-w-0 break-all text-sm">
              {detailResult ? (
                <span className="flex items-center gap-2 flex-wrap">
                  <code className="text-xs">{detailResult.image_ref}</code>
                  <Badge className="max-w-full whitespace-normal break-all">{detailResult.host}</Badge>
                </span>
              ) : (
                "Scan Details"
              )}
            </Dialog.Title><Dialog.Close />
          </div>

          <Dialog.Body>
            {detailError ? (
              <HistoryError label="scan details" retry={retryDetail} />
            ) : isDetailLoading ? (
              <HistoryLoading label="scan details" />
            ) : detailResult ? (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div>
                    <span className="text-content-subtle">Scanner:</span>{" "}
                    <span className="capitalize">{detailResult.scanner}</span>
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

                <ScanResultPanel result={detailResult} />
              </div>
            ) : null}
          </Dialog.Body>
        </Dialog.Popup>
      </Dialog>
    </div>
  );
}
