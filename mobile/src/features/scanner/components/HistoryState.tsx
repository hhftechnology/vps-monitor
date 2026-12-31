import { Button } from "@/design-system/components/Button";
import { Card } from "@/design-system/components/Card";
import { Skeleton } from "@/design-system/components/Skeleton";

export function HistoryLoading({ label }: { label: string }) {
  return (
    <div role="status" aria-busy="true" className="space-y-3">
      <span className="sr-only">Loading {label}…</span>
      {[0, 1, 2].map((key) => (
        <Card key={key}>
          <Skeleton className="h-5 w-3/4" />
          <Skeleton className="h-5 w-1/2" />
          <Skeleton className="h-4 w-2/3" />
        </Card>
      ))}
    </div>
  );
}

export function HistoryError({ label, retry }: { label: string; retry: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-3 py-4">
      <p>Could not load {label}.</p>
      <Button appearance="secondary" size="large" onClick={() => retry()}>Retry</Button>
    </div>
  );
}
