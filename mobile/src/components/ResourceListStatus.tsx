import { Button } from "@/design-system/components/Button";
import { Skeleton } from "@/design-system/components/Skeleton";

interface ResourceListStatusProps {
  resource: string;
  loading: boolean;
  error: Error | null;
  retry: () => void;
  retrying: boolean;
  stale: boolean;
}

export function ResourceListStatus({ resource, loading, error, retry, retrying, stale }: ResourceListStatusProps) {
  if (loading) {
    return (
      <div className="space-y-3" aria-busy="true" role="status">
        <span className="sr-only">Loading {resource}…</span>
        {[0, 1, 2].map((row) => (
          <div key={row} className="glass-panel flex items-start gap-3 rounded-xl p-4">
            <Skeleton className="size-8 rounded-lg" />
            <div className="flex-1 space-y-2">
              <Skeleton className="h-4 w-3/4" />
              <Skeleton className="h-3 w-1/2" />
            </div>
          </div>
        ))}
      </div>
    );
  }
  if (!error) return null;

  return (
    <div role="alert" className="mb-4 rounded-xl bg-feedback-danger-foreground/10 p-4 text-sm text-feedback-danger-foreground">
      <p className="font-medium">Failed to load {resource}</p>
      <p className="mt-1 break-words text-xs">{error.message}</p>
      {stale && <p className="mt-1">Showing the last available data.</p>}
      <Button className="mt-3" appearance="secondary" disabled={retrying} onClick={retry}>
        {retrying ? "Retrying…" : "Retry"}
      </Button>
    </div>
  );
}
