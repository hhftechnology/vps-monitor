import { Button } from "@/design-system/components/Button";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useContainers, useContainerAction } from "@/hooks/use-containers";
import { useSystemStats } from "@/hooks/use-system-stats";
import ContainerCard from "@/components/ContainerCard";
import SystemStatsGrid from "@/components/SystemStatsGrid";
import { Input } from "@/design-system/components/Input";
import { Search, Loader2 } from "lucide-react";
import { toast } from "@/lib/notifications";

const stateFilters = ["all", "running", "exited", "paused", "restarting"] as const;
const COMPOSE_PROJECT_LABEL = "com.docker.compose.project";

const Index = () => {
  const navigate = useNavigate();
  const { data, isLoading, error } = useContainers();
  const { mutate: doAction } = useContainerAction();
  const { data: systemStats, isLoading: statsLoading } = useSystemStats();
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<string>("all");
  const [expandedProjects, setExpandedProjects] = useState<string[]>(["Standalone"]);

  const containers = data?.containers || [];
  const readOnly = data?.readOnly ?? false;
  const hostErrors = data?.hostErrors;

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
  }, {});

  const counts = {
    all: containers.length,
    running: containers.filter((c) => c.state === "running").length,
    exited: containers.filter((c) => c.state === "exited").length,
    paused: containers.filter((c) => c.state === "paused").length,
    restarting: containers.filter((c) => c.state === "restarting").length,
  };

  const handleAction = (id: string, host: string, action: "start" | "stop" | "restart" | "remove") => {
    doAction(
      { id, action, host },
      {
        onSuccess: (result) =>
          toast[result?.status === "pending" ? "info" : "success"](
            result?.message || `Container ${action}ed successfully`,
          ),
        onError: (err) => toast.error(`Failed to ${action} container`, {
          description: err instanceof Error ? err.message : "Unknown error",
        }),
      }
    );
  };

  return (
    <div className="pt-4 px-4 max-w-2xl mx-auto">
      <h1 className="text-xl font-bold mb-4">Dashboard</h1>

      {hostErrors && hostErrors.length > 0 && (
        <div className="mb-4 rounded-xl bg-feedback-warning-foreground/10 px-3 py-2 text-xs text-feedback-warning-foreground">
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

      <SystemStatsGrid
        stats={systemStats}
        isLoading={statsLoading}
        containersRunning={counts.running}
        containersTotal={counts.all}
      />

      <h2 className="text-base font-semibold mb-3">Containers</h2>

      <div className="relative mb-3">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-content-subtle" />
        <Input
          placeholder="Search containers..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="pl-9 h-10"
        />
      </div>

      <div className="flex gap-2 mb-4 overflow-x-auto pb-1">
        {stateFilters.map((s) => (
          <Button appearance="ghost"
            key={s}
            onClick={() => setFilter(s)}
            className={`px-3 py-1 rounded-full text-xs font-medium whitespace-nowrap transition-colors ${
              filter === s
                ? "bg-action-primary-background text-action-primary-foreground"
                : "bg-surface-background-subtle text-content-primary"
            }`}
          >
            {s.charAt(0).toUpperCase() + s.slice(1)} ({counts[s as keyof typeof counts]})
          </Button>
        ))}
      </div>

      {isLoading && (
        <div className="flex items-center justify-center py-20">
          <Loader2 className="h-6 w-6 animate-spin text-action-primary-background" />
        </div>
      )}

      {error && (
        <div className="rounded-xl bg-feedback-danger-foreground/10 px-4 py-4 text-sm text-feedback-danger-foreground mb-4">
          <p className="font-medium">Failed to load containers</p>
          <p className="text-xs mt-1">
            {error instanceof Error ? error.message : "Check your server connection and Docker host configuration."}
          </p>
        </div>
      )}

      {!isLoading && !error && (
        <div className="space-y-3">
          {filtered.length === 0 ? (
            <p className="text-center text-content-subtle text-sm py-10">No containers found</p>
          ) : (
            Object.entries(grouped).map(([project, projectContainers]) => (
              <div key={project} className="space-y-2">
                <Button appearance="ghost"
                  type="button"
                  className="w-full text-left text-xs font-medium text-content-subtle"
                  onClick={() =>
                    setExpandedProjects((current) =>
                      current.includes(project)
                        ? current.filter((value) => value !== project)
                        : [...current, project],
                    )
                  }
                >
                  {expandedProjects.includes(project) ? "▼" : "▶"} {project} ({projectContainers.length})
                </Button>
                {expandedProjects.includes(project)
                  ? projectContainers.map((c) => (
                      <ContainerCard
                        key={c.id}
                        container={c}
                        readOnly={readOnly}
                        onStart={(id, host) => handleAction(id, host, "start")}
                        onStop={(id, host) => handleAction(id, host, "stop")}
                        onRestart={(id, host) => handleAction(id, host, "restart")}
                        onRemove={(id, host) => handleAction(id, host, "remove")}
                        onClick={(id, host) => navigate(`/container/${id}?host=${encodeURIComponent(host)}`)}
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
