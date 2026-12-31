import { ProgressBar } from "@/design-system/components/ProgressBar";
export function Progress({ value, className }: { value?: number; className?: string; indicatorClassName?: string }) {
  return <ProgressBar value={value ?? 0} aria-label="Progress" valueLabel={false} className={className} />;
}
