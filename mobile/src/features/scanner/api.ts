import { apiClient, buildApiUrl, buildAuthHeaders } from "@/lib/api-client";

import type {
  BulkScanJob,
  HistoryPage,
  HistoryQueryParams,
  SBOMFormat,
  SBOMHistoryPage,
  SBOMHistoryQueryParams,
  SBOMJob,
  SBOMResult,
  SBOMedImage,
  ScanJob,
  ScanResult,
  ScannedImage,
  ScannerConfig,
  ScannerType,
  AutoScanStatus,
} from "./types";

export interface StartScanParams {
  imageRef: string;
  host: string;
  scanner?: ScannerType;
}

export interface StartBulkScanParams {
  scanner?: ScannerType;
  hosts?: string[];
}

export interface GenerateSBOMParams {
  imageRef: string;
  host: string;
  format?: SBOMFormat;
  force?: boolean;
}

export async function getScannerConfig() {
  const response = await apiClient<{ config: ScannerConfig }>("/api/v1/settings/scan");
  return response.config;
}

export async function updateScannerConfig(config: ScannerConfig) {
  const response = await apiClient<{ config: ScannerConfig }>("/api/v1/settings/scan", {
    method: "PUT",
    body: JSON.stringify(config),
  });
  return response.config;
}

export async function testScanNotification() {
  await apiClient("/api/v1/settings/scan/test-notification", { method: "POST" });
}

export async function startScan(params: StartScanParams) {
  const response = await apiClient<{ job: ScanJob }>("/api/v1/scan", {
    method: "POST",
    body: JSON.stringify(params),
  });
  return response.job;
}

export async function startBulkScan(params: StartBulkScanParams) {
  const response = await apiClient<{ job: BulkScanJob }>("/api/v1/scan/bulk", {
    method: "POST",
    body: JSON.stringify(params),
  });
  return response.job;
}

export async function getScanJob(id: string) {
  return apiClient<{ job?: ScanJob; bulkJob?: BulkScanJob }>(`/api/v1/scan/jobs/${id}`);
}

export async function cancelScanJob(id: string) {
  await apiClient(`/api/v1/scan/jobs/${id}`, { method: "DELETE" });
}

export async function getLatestScanResult(imageRef: string, host: string) {
  try {
    const response = await apiClient<{ result: ScanResult }>(
      `/api/v1/scan/results/${encodeURIComponent(imageRef)}/latest?host=${encodeURIComponent(host)}`
    );
    return response.result;
  } catch {
    return null;
  }
}

export async function generateSBOM(params: GenerateSBOMParams) {
  const response = await apiClient<{ job: SBOMJob }>("/api/v1/scan/sbom", {
    method: "POST",
    body: JSON.stringify(params),
  });
  return response.job;
}

export async function getSBOMJob(id: string) {
  const response = await apiClient<{ job: SBOMJob }>(`/api/v1/scan/sbom/${id}`);
  return response.job;
}

// --- History API ---

export async function getScanHistory(params: HistoryQueryParams): Promise<HistoryPage> {
  const searchParams = new URLSearchParams();
  if (params.image) searchParams.set("image", params.image);
  if (params.host) searchParams.set("host", params.host);
  if (params.min_severity) searchParams.set("min_severity", params.min_severity);
  if (params.start_date) searchParams.set("start_date", String(params.start_date));
  if (params.end_date) searchParams.set("end_date", String(params.end_date));
  if (params.page) searchParams.set("page", String(params.page));
  if (params.page_size) searchParams.set("page_size", String(params.page_size));
  if (params.sort_by) searchParams.set("sort_by", params.sort_by);
  if (params.sort_dir) searchParams.set("sort_dir", params.sort_dir);

  return apiClient<HistoryPage>(`/api/v1/scan/history?${searchParams.toString()}`);
}

export async function getScanHistoryDetail(id: string): Promise<ScanResult> {
  const data = await apiClient<{ result: ScanResult }>(`/api/v1/scan/history/${id}`);
  return data.result;
}

export async function getScannedImages(): Promise<ScannedImage[]> {
  const data = await apiClient<{ images: ScannedImage[] }>("/api/v1/scan/history/images");
  return data.images;
}

export async function getAutoScanStatus(): Promise<AutoScanStatus> {
  return apiClient<AutoScanStatus>("/api/v1/scan/autoscan/status");
}

export async function downloadSBOM(id: string) {
  const response = await fetch(buildApiUrl(`/api/v1/scan/sbom/${id}`, { download: true }), {
    headers: buildAuthHeaders(),
  });

  if (!response.ok) {
    const message = await response.text();
    throw new Error(message || `Request failed with status ${response.status}`);
  }

  return response.blob();
}

export async function getSBOMHistory(params: SBOMHistoryQueryParams): Promise<SBOMHistoryPage> {
  const searchParams = new URLSearchParams();
  if (params.image) searchParams.set("image", params.image);
  if (params.host) searchParams.set("host", params.host);
  if (params.format) searchParams.set("format", params.format);
  if (params.start_date) searchParams.set("start_date", String(params.start_date));
  if (params.end_date) searchParams.set("end_date", String(params.end_date));
  if (params.page) searchParams.set("page", String(params.page));
  if (params.page_size) searchParams.set("page_size", String(params.page_size));
  if (params.sort_by) searchParams.set("sort_by", params.sort_by);
  if (params.sort_dir) searchParams.set("sort_dir", params.sort_dir);

  return apiClient<SBOMHistoryPage>(`/api/v1/scan/sbom/history?${searchParams.toString()}`);
}

export async function getSBOMHistoryDetail(id: string): Promise<SBOMResult> {
  const data = await apiClient<{ result: SBOMResult }>(`/api/v1/scan/sbom/history/${id}`);
  return data.result;
}

export async function getSBOMedImages(): Promise<SBOMedImage[]> {
  const data = await apiClient<{ images: SBOMedImage[] }>("/api/v1/scan/sbom/history/images");
  return data.images;
}

export async function deleteSBOMHistory(id: string): Promise<void> {
  await apiClient(`/api/v1/scan/sbom/history/${id}`, { method: "DELETE" });
}

export async function downloadSBOMHistoryFile(id: string): Promise<Blob> {
  const response = await fetch(buildApiUrl(`/api/v1/scan/sbom/history/${id}/download`), {
    headers: buildAuthHeaders(),
  });

  if (!response.ok) {
    const message = await response.text();
    throw new Error(message || `Request failed with status ${response.status}`);
  }

  return response.blob();
}
