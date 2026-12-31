import { Button } from "@/design-system/components/Button";
import { useState } from "react";
import { Skeleton } from "@/design-system/components/Skeleton";
import { useContainers, useContainerAction } from "@/hooks/use-containers";
import { useSystemStats } from "@/hooks/use-system-stats";
import ContainerCard from "@/components/ContainerCard";
import SystemStatsGrid from "@/components/SystemStatsGrid";
import { Input } from "@/design-system/components/Input";
import { Select } from "@/design-system/components/Select";
import { ChevronRight, Search } from "lucide-react";
import { toast } from "@/lib/notifications";

const stateFilters = ["all", "running", "exited", "paused", "restarting"] as const;
const COMPOSE_PROJECT_LABEL = "com.docker.compose.project";

const actionMessages = {
  start: "Container started",
  stop: "Container stopped",
  restart: "Container restarted",
  remove: "Container removed",
};

const Index = () => {
  const { data, isLoading, error, refetch } = useContainers();
  const { mutate: doAction, isPending } = useContainerAction();
  const { data: systemStats, isLoading: statsLoading, error: statsError, refetch: refetchStats } = useSystemStats();
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<string>("all");
  const [expandedProjects, setExpandedProjects] = useState<string[]>(["Standalone"]);

  const containers = data?.containers || [];
  const readOnly = data?.readOnly === true;
  const hostErrors = data?.hostErrors;
  const countsKnown = !!data && !error && !hostErrors?.length;

  const filtered = containers.filter((c) => {
    if (filter !== "all" && c.state !== filter) return false;
    if (search) {
      const q = search.toLowerCase();
      return c.name.toLowerCase().includes(q) || c.id.toLowerCase().includes(q) || c.image.toLowerCase().includes(q);
    }
    return true;
  });

  const grouped = filtered.reduce<Record<string, typeof filtered>>((acc, container) => {
    const project = container.labels?.[COMPOSE_PROJECT_LABEL]?.trim() || "Standalone";
    acc[project] = acc[project] || [];
    acc[project].push(container);
    return acc;
  }, Object.create(null));

  const counts = {
    all: containers.length,
    running: containers.filter((c) => c.state === "running").length,
    exited: containers.filter((c) => c.state === "exited").length,
    paused: containers.filter((c) => c.state === "paused").length,
    restarting: containers.filter((c) => c.state === "restarting").length,
  };

  const handleAction = (id: string, host: string, action: keyof typeof actionMessages) => {
    if (!host || !data || readOnly || error || isPending) return;
    doAction(
      { id, action, host },
      {
        onSuccess: (result) =>
          toast[result?.status === "pending" ? "info" : "success"](
            result?.message || (result?.status === "pending" ? "Container action queued" : actionMessages[action]),
          ),
        onError: (err) => toast.error(`Failed to ${action} container`, {
          description: err instanceof Error ? err.message : "Unknown error",
        }),
      }
    );
  };

  return (
    <div className="py-4 px-4 max-w-2xl mx-auto">
      <h1 className="text-xl font-bold mb-4">Dashboard</h1>

      {hostErrors && hostErrors.length > 0 && (
        <div role="alert" className="break-words mb-4 rounded-xl bg-feedback-warning-foreground/10 px-3 py-2 text-xs text-feedback-warning-foreground">
          <p className="font-medium mb-1">Some hosts could not be reached:</p>
          {hostErrors.map((he) => (
            <p key={he.host}>{he.host}: {he.message || he.error || "Host unavailable"}</p>
          ))}
        </div>
      )}

      {readOnly && (
        <div className="mb-4 rounded-xl bg-feedback-warning-foreground/10 px-3 py-2 text-xs text-feedback-warning-foreground">
          Server is in read-only mode. Container actions and terminal access are disabled.
        </div>
      )}

      {statsError && (
        <div role="alert" className="mb-4 space-y-2 text-sm">
          <p>System statistics unavailable.</p>
          <Button appearance="secondary" onClick={() => void refetchStats()}>Retry statistics</Button>
        </div>
      )}
      <SystemStatsGrid
        stats={statsError ? undefined : systemStats}
        isLoading={statsLoading}
        containersRunning={countsKnown ? counts.running : undefined}
        containersTotal={countsKnown ? counts.all : undefined}
      />

      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">Containers</h2>
        <div className="min-w-0 w-40">
          <Select aria-label="Container state" value={filter} onValueChange={(value) => setFilter(typeof value === "string" ? value : "all")} size="large">
            {stateFilters.map((state) => (
              <Select.Item key={state} value={state}>
                {state.charAt(0).toUpperCase() + state.slice(1)}{countsKnown ? ` (${counts[state]})` : ""}
              </Select.Item>
            ))}
          </Select>
        </div>
      </div>

      <div className="relative mb-3">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-content-subtle" />
        <Input
          aria-label="Search containers"
          placeholder="Search containers..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          size="large"
          className="pl-9"
        />
      </div>

      {isLoading && (
        <div aria-busy="true" aria-label="Loading containers" role="region" className="space-y-3">
          <span className="sr-only">Loading containers…</span>
          <Skeleton className="h-32 w-full rounded-xl" />
          <Skeleton className="h-32 w-full rounded-xl" />
        </div>
      )}

      {error && (
        <div role="alert" className="break-words rounded-xl bg-feedback-danger-foreground/10 px-4 py-4 text-sm text-feedback-danger-foreground mb-4">
          <p className="font-medium">Failed to load containers</p>
          <p className="text-xs mt-1">
            {error instanceof Error ? error.message : "Check your server connection and Docker host configuration."}
          </p>
          <Button appearance="secondary" className="mt-2" onClick={() => void refetch()}>Retry containers</Button>
        </div>
      )}

      {!isLoading && !error && (
        <div className="space-y-3">
          {filtered.length === 0 ? (
            <div className="text-center text-content-subtle text-sm py-6 space-y-3">
              {search || filter !== "all" ? (
                <>
                  <p>{hostErrors?.length ? "No matches on reachable hosts." : "No containers match these filters."}</p>
                  <Button appearance="secondary" onClick={() => { setSearch(""); setFilter("all"); }}>Clear filters</Button>
                </>
              ) : hostErrors?.length ? (
                <Button appearance="secondary" onClick={() => void refetch()}>Retry containers</Button>
              ) : (
                <p>No containers yet. Deploy a container on a connected host to see it here.</p>
              )}
            </div>
          ) : (
            Object.entries(grouped).map(([project, projectContainers]) => (
              <div key={project} className="space-y-2">
                <Button appearance="ghost"
                  type="button"
                  aria-expanded={expandedProjects.includes(project)}
                  className="w-full justify-start text-left text-sm font-medium text-content-subtle h-auto min-h-10 whitespace-normal break-all"
                  onClick={() =>
                    setExpandedProjects((current) =>
                      current.includes(project)
                        ? current.filter((value) => value !== project)
                        : [...current, project],
                    )
                  }
                >
                  <ChevronRight aria-hidden="true" className={`size-4 shrink-0 transition-transform ${expandedProjects.includes(project) ? "rotate-90" : ""}`} />
                  {project} ({projectContainers.length})
                </Button>
                {expandedProjects.includes(project)
                  ? projectContainers.map((c) => (
                      <ContainerCard
                        key={JSON.stringify([c.host, c.id])}
                        container={c}
                        readOnly={readOnly}
                        busy={isPending}
                        onAction={handleAction}
                      />
                    ))
                  : null}
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
};

export default Index;
