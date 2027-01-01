import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import {
  cancelScanJob,
  deleteSBOMHistory,
  generateSBOM,
  getAutoScanStatus,
  getLatestScanResult,
  getSBOMJob,
  getSBOMHistory,
  getSBOMHistoryDetail,
  getSBOMedImages,
  getScanHistory,
  getScanHistoryDetail,
  getScanJob,
  getScannedImages,
  getScannerConfig,
  startBulkScan,
  startScan,
  testScanNotification,
  updateScannerConfig,
  type GenerateSBOMParams,
  type StartBulkScanParams,
  type StartScanParams,
} from "./api";
import type { HistoryQueryParams, SBOMHistoryQueryParams, ScannerConfig } from "./types";

const scannerConfigKey = ["mobile-scanner-config"] as const;

export function useScannerConfig() {
  return useQuery({
    queryKey: scannerConfigKey,
    queryFn: getScannerConfig,
    staleTime: 30_000,
  });
}

export function useUpdateScannerConfig() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (config: ScannerConfig) => updateScannerConfig(config),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: scannerConfigKey });
    },
  });
}

export function useTestScanNotification() {
  return useMutation({
    mutationFn: () => testScanNotification(),
  });
}

export function useStartScan() {
  return useMutation({
    mutationFn: (params: StartScanParams) => startScan(params),
  });
}

export function useStartBulkScan() {
  return useMutation({
    mutationFn: (params: StartBulkScanParams) => startBulkScan(params),
  });
}

export function useScanJob(id: string | null, enabled = true) {
  return useQuery({
    queryKey: ["mobile-scan-job", id],
    queryFn: () => getScanJob(id as string),
    enabled: enabled && !!id,
    refetchInterval: (query) => {
      const data = query.state.data;
      if (!data) return 2000;
      const job = data.job ?? data.bulkJob;
      if (!job) return false;
      return ["complete", "failed", "cancelled"].includes(job.status) ? false : 2000;
    },
  });
}

export function useCancelScan() {
  return useMutation({
    mutationFn: (id: string) => cancelScanJob(id),
  });
}

export function useGenerateSBOM() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (params: GenerateSBOMParams) => generateSBOM(params),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["mobile-sbomed-images"] });
      queryClient.invalidateQueries({ queryKey: ["mobile-sbom-history"] });
    },
  });
}

export function useSBOMJob(id: string | null, enabled = true) {
  return useQuery({
    queryKey: ["mobile-sbom-job", id],
    queryFn: () => getSBOMJob(id as string),
    enabled: enabled && !!id,
    refetchInterval: (query) => {
      const data = query.state.data;
      if (!data) return 2000;
      return ["complete", "failed", "cancelled"].includes(data.status) ? false : 2000;
    },
  });
}

export function useLatestScanResult(imageRef: string, host: string) {
  return useQuery({
    queryKey: ["mobile-latest-scan-result", imageRef, host],
    queryFn: () => getLatestScanResult(imageRef, host),
    staleTime: 60_000,
    retry: false,
  });
}

// --- History hooks ---

export function useScanHistory(params: HistoryQueryParams) {
  return useQuery({
    queryKey: ["mobile-scan-history", params],
    queryFn: () => getScanHistory(params),
    staleTime: 10_000,
  });
}

export function useScanHistoryDetail(id: string | null) {
  return useQuery({
    queryKey: ["mobile-scan-history-detail", id],
    queryFn: () => getScanHistoryDetail(id!),
    enabled: !!id,
    staleTime: 60_000,
  });
}

export function useScannedImages() {
  return useQuery({
    queryKey: ["mobile-scanned-images"],
    queryFn: getScannedImages,
    staleTime: 30_000,
  });
}

export function useAutoScanStatus() {
  return useQuery({
    queryKey: ["mobile-auto-scan-status"],
    queryFn: getAutoScanStatus,
    staleTime: 15_000,
  });
}

export function useSBOMHistory(params: SBOMHistoryQueryParams) {
  return useQuery({
    queryKey: ["mobile-sbom-history", params],
    queryFn: () => getSBOMHistory(params),
    staleTime: 10_000,
  });
}

export function useSBOMHistoryDetail(id: string | null) {
  return useQuery({
    queryKey: ["mobile-sbom-history-detail", id],
    queryFn: () => getSBOMHistoryDetail(id!),
    enabled: !!id,
    staleTime: 60_000,
  });
}

export function useSBOMedImages() {
  return useQuery({
    queryKey: ["mobile-sbomed-images"],
    queryFn: getSBOMedImages,
    staleTime: 30_000,
  });
}

export function useDeleteSBOMHistory() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => deleteSBOMHistory(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["mobile-sbom-history"] });
      queryClient.invalidateQueries({ queryKey: ["mobile-sbomed-images"] });
    },
  });
}
