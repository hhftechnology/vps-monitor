import { useMemo, useState } from "react";
import { PlayIcon, RefreshCcwIcon, SquareIcon } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useContainersQuery } from "@/features/containers/hooks/use-containers-query";

import { ContainerStatsCard } from "./container-stats-card";

export function StatsPage() {
  const { data, isLoading, error, refetch, isRefetching } =
    useContainersQuery();
  const [searchText, setSearchText] = useState("");
  const [enabledContainers, setEnabledContainers] = useState<Set<string>>(
    new Set()
  );

  const containers = data?.containers ?? [];

  // Filter to only running containers (stats only available for running containers)
  const runningContainers = useMemo(() => {
    return containers.filter(
      (c) => c.state.toLowerCase() === "running"
    );
  }, [containers]);

  // Filter by search text
  const filteredContainers = useMemo(() => {
    if (!searchText) return runningContainers;
    const search = searchText.toLowerCase();
    return runningContainers.filter(
      (c) =>
        c.names.some((n) => n.toLowerCase().includes(search)) ||
        c.image.toLowerCase().includes(search) ||
        c.id.toLowerCase().startsWith(search)
    );
  }, [runningContainers, searchText]);

  const handleToggleContainer = (containerId: string) => {
    setEnabledContainers((prev) => {
      const next = new Set(prev);
      if (next.has(containerId)) {
        next.delete(containerId);
      } else {
        next.add(containerId);
      }
      return next;
    });
  };

  const handleEnableAll = () => {
    setEnabledContainers(new Set(filteredContainers.map((c) => c.id)));
  };

  const handleDisableAll = () => {
    setEnabledContainers(new Set());
  };

  const enabledCount = filteredContainers.filter((c) =>
    enabledContainers.has(c.id)
  ).length;
  const allEnabled = enabledCount === filteredContainers.length && filteredContainers.length > 0;

  if (isLoading) {
    return (
      <Card aria-busy="true" aria-label="Loading stats" className="gap-4">
        <span role="status" className="sr-only">Loading stats…</span>
        <Skeleton className="h-6 w-40" />
        <Skeleton className="h-10 w-full max-w-sm" />
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2].map((key) => <Skeleton key={key} className="h-36 w-full" />)}
        </div>
      </Card>
    );
  }

  if (error) {
    return (
      <Card>
        <CardContent role="alert" className="space-y-3 px-0 py-8 text-center [overflow-wrap:anywhere]">
          <p className="text-destructive">Failed to load containers: {error.message}</p>
          <Button variant="outline" disabled={isRefetching} onClick={() => refetch()}>Retry</Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="min-w-0 grid-cols-1 px-0">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <h1 className="text-xl font-semibold tracking-tight">Container Stats</h1>
              <p className="text-sm text-muted-foreground">
                Real-time resource monitoring for running containers
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Badge variant="outline">
                {enabledCount} / {filteredContainers.length} streaming
              </Badge>
              <Button
                variant="outline"
                size="icon"
                aria-label="Refresh stats"
                onClick={() => refetch()}
                disabled={isRefetching}
              >
                <RefreshCcwIcon
                  className={`size-4 ${isRefetching ? "animate-spin" : ""}`}
                />
              </Button>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3 pt-2">
            <Input
              aria-label="Search containers"
              placeholder="Search containers..."
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              className="min-w-0 w-full sm:max-w-sm"
            />
            <div className="flex gap-2">
              <Button
                variant="outline"
                className="min-h-10"
                disabled={!filteredContainers.length}
                onClick={allEnabled ? handleDisableAll : handleEnableAll}
              >
                {allEnabled ? (
                  <>
                    <SquareIcon className="size-4" />
                    Stop All
                  </>
                ) : (
                  <>
                    <PlayIcon className="mr-2 size-4" />
                    Start All
                  </>
                )}
              </Button>
            </div>
          </div>
        </CardHeader>
      </Card>

      {data?.hostErrors?.map(({ host, message }) => (
        <p role="status" className="text-feedback-warning-foreground [overflow-wrap:anywhere]" key={host}>{host}: {message}</p>
      ))}
      {runningContainers.length === 0 ? (
        <Card>
          <CardContent className="py-8 text-center text-muted-foreground">
            {data?.hostErrors?.length
              ? "No running containers reported by reachable hosts."
              : "Start a container to view its live stats."}
          </CardContent>
        </Card>
      ) : filteredContainers.length === 0 ? (
        <Card>
          <CardContent className="py-8 text-center text-muted-foreground">
            <p>No containers match your search.</p>
            <Button variant="ghost" onClick={() => setSearchText("")}>Clear search</Button>
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filteredContainers.map((container) => (
            <ContainerStatsCard
              key={container.id}
              container={container}
              isEnabled={enabledContainers.has(container.id)}
              onToggle={() => handleToggleContainer(container.id)}
            />
          ))}
        </div>
      )}
    </div>
  );
}
