function toSafeNumber(value: number | null | undefined): number {
  if (typeof value !== "number" || Number.isNaN(value) || !Number.isFinite(value)) {
    return 0;
  }
  return value;
}

export function roundTo(value: number | null | undefined, decimals = 1): number {
  const safe = toSafeNumber(value);
  const scale = 10 ** decimals;
  return Math.round(safe * scale) / scale;
}

export function formatPercent(value: number | null | undefined, decimals = 1): string {
  return `${roundTo(value, decimals).toFixed(decimals)}%`;
}

export function formatCompactNumber(value: number | null | undefined, maxDecimals = 2): string {
  return new Intl.NumberFormat("en-US", {
    minimumFractionDigits: 0,
    maximumFractionDigits: maxDecimals,
  }).format(toSafeNumber(value));
}
