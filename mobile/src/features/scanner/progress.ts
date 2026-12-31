export interface FormattedProgress {
  label: string;
  detail?: string;
}

export interface ProgressInput {
  progress?: string;
  status: string;
}

/**
 * Splits a backend heartbeat string like
 *   "Scanning... 0:32 elapsed, 12.4 MB output"
 * into a label ("Scanning") and a detail line ("0:32 elapsed · 12.4 MB output")
 * suitable for two-line rendering on mobile cards. Falls back to the raw
 * progress (or status) when the heartbeat format is absent.
 */
export function formatScanProgress(job: ProgressInput): FormattedProgress {
  const raw = job.progress?.trim();
  if (!raw) {
    return { label: job.status };
  }

  const idx = raw.indexOf("...");
  if (idx === -1) {
    return { label: raw };
  }

  const label = raw.slice(0, idx).trim() || job.status;
  const detail = raw
    .slice(idx + 3)
    .trim()
    .replace(/,\s+/g, " · ");

  return detail ? { label, detail } : { label };
}
