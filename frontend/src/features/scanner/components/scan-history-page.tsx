import { useContainersQuery } from "@/features/containers/hooks/use-containers-query";
import { DeleteHistoryAction } from "./delete-history-action";
import { Skeleton } from "@/design-system/components/Skeleton";
import { toast } from "@/lib/notifications";
import { Button as ActionButton } from "@/design-system/components/Button";
import type { Dispatch, SetStateAction } from "react";
import { useState } from "react";
import { format } from "date-fns";
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  DownloadIcon,
  HistoryIcon,
  SearchIcon,
  XIcon,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectItem,
  } from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

import { useScanHistory, useScanHistoryDetail, useScannedImages, useDeleteScanHistory } from "../hooks/use-scan-query";
import { exportScanHistory } from "../api/get-scan-history";
import { ScanResultsSummary } from "./scan-results-summary";
import { ScanResultsTable } from "./scan-results-table";
import type { HistoryQueryParams } from "../types";

export const SEVERITY_OPTIONS = ["Critical", "High", "Medium", "Low", "Negligible", "Unknown"] as const;
export type SeverityOption = typeof SEVERITY_OPTIONS[number] | "all" | "";

function toggleSort(
  setParams: Dispatch<SetStateAction<HistoryQueryParams>>,
  sortBy: NonNullable<HistoryQueryParams["sort_by"]>
) {
  setParams((prev) => ({
    ...prev,
    sort_by: sortBy,
    sort_dir: prev.sort_dir === "desc" ? "asc" : "desc",
  }));
}

function getAriaSort(
  params: HistoryQueryParams,
  sortBy: NonNullable<HistoryQueryParams["sort_by"]>
): "none" | "ascending" | "descending" {
  if (params.sort_by !== sortBy) return "none";
  return params.sort_dir === "asc" ? "ascending" : "descending";
}

export function ScanHistoryPage() {
  const [params, setParams] = useState<HistoryQueryParams>({
    page: 1,
    page_size: 20,
    sort_by: "completed_at",
    sort_dir: "desc",
  });
  const [imageFilter, setImageFilter] = useState("");
  const [hostFilter, setHostFilter] = useState<string>("");
  const [severityFilter, setSeverityFilter] = useState<SeverityOption>("");
  const [selectedScanId, setSelectedScanId] = useState<string | null>(null);

  const { data: historyData, isLoading, isError, refetch } = useScanHistory({
    ...params,
    image: imageFilter || undefined,
    host: hostFilter || undefined,
    min_severity: (severityFilter === "all" || severityFilter === "") ? undefined : severityFilter,
  });
  const { data: scannedImages } = useScannedImages();
  const { data: detailResult, isLoading: isDetailLoading, isError: detailError, refetch: retryDetail } = useScanHistoryDetail(selectedScanId);
  const permissions = useContainersQuery();
  const writable = !permissions.isError && permissions.data?.readOnly === false;
  const deleteMutation = useDeleteScanHistory();

  const uniqueHosts = Array.from(
    new Set(scannedImages?.map((img) => img.host) ?? [])
  );

  const clearFilters = () => {
    setImageFilter("");
    setHostFilter("");
    setSeverityFilter("");
    setParams((prev) => ({ ...prev, page: 1 }));
  };

  const hasFilters = imageFilter || hostFilter || severityFilter;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <HistoryIcon className="size-6" />
          <h1 className="text-2xl font-bold">Scan History</h1>
        </div>
        {historyData && (
          <p className="text-sm text-muted-foreground">
            {historyData.total} total scans
          </p>
        )}
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[200px] max-w-[300px]">
          <SearchIcon className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
          <Input
            aria-label="Filter by image"
            placeholder="Filter by image..."
            value={imageFilter}
            onChange={(e) => {
              setImageFilter(e.target.value);
              setParams((prev) => ({ ...prev, page: 1 }));
            }}
            className="pl-9"
          />
        </div>

        <Select value={hostFilter} onValueChange={(v) => {
          setHostFilter(v === "all" ? "" : v);
          setParams((prev) => ({ ...prev, page: 1 }));
        }} className="w-[160px]" aria-label="All hosts" placeholder="All hosts">
            <SelectItem value="all">All hosts</SelectItem>
            {uniqueHosts.map((host) => (
              <SelectItem key={host} value={host}>
                {host}
              </SelectItem>
            ))}
        </Select>

        <Select value={severityFilter} onValueChange={(v) => {
          setSeverityFilter(v === "all" ? "" : v as SeverityOption);
          setParams((prev) => ({ ...prev, page: 1 }));
        }} className="w-[160px]" aria-label="Any severity" placeholder="Any severity">
            <SelectItem value="all">Any severity</SelectItem>
            <SelectItem value="Critical">Critical</SelectItem>
            <SelectItem value="High">High+</SelectItem>
            <SelectItem value="Medium">Medium+</SelectItem>
            <SelectItem value="Low">Low+</SelectItem>
        </Select>

        {hasFilters && (
          <Button variant="ghost" size="sm" onClick={clearFilters}>
            <XIcon className="size-4 mr-1" />
            Clear
          </Button>
        )}
      </div>

      {/* Results Table */}
      {isError && (
        <div role="alert" className="flex flex-wrap items-center gap-3">
          <p>Could not load scan history.</p>
          <Button variant="secondary" onClick={() => void refetch()}>Retry</Button>
        </div>
      )}
      <div className="border rounded-lg">
        <Table aria-busy={isLoading}>
          <TableHeader>
            <TableRow>
              <TableHead>Image</TableHead>
              <TableHead>Host</TableHead>
              <TableHead>Scanner</TableHead>
              <TableHead>Vulnerabilities</TableHead>
              <TableHead aria-sort={getAriaSort(params, "completed_at")}>
                <ActionButton appearance="ghost"
                  type="button"
                  className="inline-flex items-center gap-1 font-medium"
                  onClick={() => toggleSort(setParams, "completed_at")}
                >
                  Date
                  {params.sort_by === "completed_at" && (params.sort_dir === "desc" ? "\u2193" : "\u2191")}
                </ActionButton>
              </TableHead>
              <TableHead>Duration</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading ? (
              <TableRow>
                <TableCell colSpan={7} className="space-y-3 py-4">
                  <span role="status" className="sr-only">Loading scan history…</span>
                  <Skeleton className="h-6 w-3/4" />
                  <Skeleton className="h-6 w-2/3" />
                  <Skeleton className="h-6 w-3/4" />
                </TableCell>
              </TableRow>
            ) : !historyData?.results.length ? (
              !isError && (
                <TableRow>
                  <TableCell colSpan={7} className="text-center py-8 text-muted-foreground whitespace-normal">
                    {hasFilters
                      ? "No scans match these filters."
                      : "No scan history found. Scan an image to see results here."}
                  </TableCell>
                </TableRow>
              )
            ) : (
              historyData.results.map((result) => (
                <TableRow key={result.id}>
                  <TableCell className="font-mono text-sm max-w-[250px] truncate">
                    <ActionButton appearance="ghost"
                      type="button"
                      className="max-w-full truncate text-left underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                      onClick={() => setSelectedScanId(result.id)}
                    >
                      {result.image_ref}
                    </ActionButton>
                  </TableCell>
                  <TableCell>
                    <Badge variant="outline">{result.host}</Badge>
                  </TableCell>
                  <TableCell className="capitalize">{result.scanner}</TableCell>
                  <TableCell>
                    {result.error ? "Scan failed" : <ScanResultsSummary summary={result.summary} />}
                  </TableCell>
                  <TableCell className="text-sm text-muted-foreground">
                    {format(new Date(result.completed_at * 1000), "MMM d, yyyy HH:mm")}
                  </TableCell>
                  <TableCell className="text-sm text-muted-foreground">
                    {(result.duration_ms / 1000).toFixed(1)}s
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex items-center justify-end gap-2">
                      <Button
                        variant="ghost"
                        size="icon"
                        title="Export CSV"
                        aria-label={`Export CSV for ${result.image_ref} on ${result.host}`}
                        onClick={() => {
                          exportScanHistory(result.id).catch(() => {
                            toast.error("Could not download the scan result");
                          });
                        }}
                      >
                        <DownloadIcon className="size-4" />
                      </Button>
                      {writable && (
                        <DeleteHistoryAction
                          kind="scan"
                          image={result.image_ref}
                          host={result.host}
                          disabled={deleteMutation.isPending}
                          onConfirm={() => deleteMutation.mutate(result.id, {
                            onError: () => toast.error("Could not delete the scan result"),
                          })}
                        />
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      {/* Pagination */}
      {historyData && historyData.total_pages > 1 && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-muted-foreground">
            Page {historyData.page} of {historyData.total_pages}
          </p>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={historyData.page <= 1}
              onClick={() => setParams((prev) => ({ ...prev, page: (prev.page ?? 1) - 1 }))}
            >
              <ChevronLeftIcon className="size-4" />
              Previous
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={historyData.page >= historyData.total_pages}
              onClick={() => setParams((prev) => ({ ...prev, page: (prev.page ?? 1) + 1 }))}
            >
              Next
              <ChevronRightIcon className="size-4" />
            </Button>
          </div>
        </div>
      )}

      {/* Detail Dialog */}
      <Dialog open={!!selectedScanId} onOpenChange={(open) => !open && setSelectedScanId(null)}>
        <DialogContent className="max-w-4xl max-h-[80vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {detailResult ? (
                <span className="flex flex-wrap items-center gap-2">
                  Scan: <code className="text-sm break-all">{detailResult.image_ref}</code>
                  <Badge variant="outline">{detailResult.host}</Badge>
                </span>
              ) : (
                "Scan Details"
              )}
            </DialogTitle>
          </DialogHeader>

          {detailError ? (
            <div role="alert" className="flex flex-wrap items-center gap-3">
              <p>Could not load scan details.</p>
              <Button variant="secondary" onClick={() => void retryDetail()}>Retry</Button>
            </div>
          ) : isDetailLoading ? (
            <div aria-busy="true" role="status">
              <span className="sr-only">Loading scan details…</span>
              <Skeleton className="h-20 w-full" />
            </div>
          ) : detailResult ? (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-4 text-sm">
                <div>
                  <span className="text-muted-foreground">Scanner:</span>{" "}
                  <span className="capitalize">{detailResult.scanner}</span>
                </div>
                <div>
                  <span className="text-muted-foreground">Duration:</span>{" "}
                  {(detailResult.duration_ms / 1000).toFixed(1)}s
                </div>
                <div>
                  <span className="text-muted-foreground">Completed:</span>{" "}
                  {format(new Date(detailResult.completed_at * 1000), "MMM d, yyyy HH:mm:ss")}
                </div>
                <div>
                  <span className="text-muted-foreground">Total vulnerabilities:</span>{" "}
                  {detailResult.summary.total}
                </div>
              </div>

              {detailResult.error ? <p role="alert">{detailResult.error}</p> : (
                <ScanResultsSummary summary={detailResult.summary} />
              )}

              {detailResult.vulnerabilities && detailResult.vulnerabilities.length > 0 && (
                <ScanResultsTable vulnerabilities={detailResult.vulnerabilities} />
              )}
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
