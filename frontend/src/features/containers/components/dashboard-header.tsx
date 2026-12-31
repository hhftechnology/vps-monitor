import { ChevronDownIcon } from "@/components/ui/icons";

import {
	Popover,
	PopoverContent,
	PopoverTrigger,
} from "@/components/ui/popover";

import { Skeleton } from "@/design-system/components/Skeleton";
import type { SystemStats } from "../api/get-system-stats";
import type { HostStats } from "../api/get-hosts-stats";
import { formatBytes } from "./container-utils";
import { Sparkline } from "./sparkline";

interface SystemUsageSample {
	cpuPercent: number;
	memoryPercent: number;
}

interface DashboardHeaderProps {
	totalContainers: number | undefined;
	partial: boolean;
	loading: boolean;
	stats: SystemStats | undefined;
	statsPending: boolean;
	systemHistory: SystemUsageSample[];
	hostsStats: HostStats[] | undefined;
}

function Vital({
	label,
	percent,
	history,
}: {
	label: string;
	percent: number;
	history: number[];
}) {
	return (
		<div className="flex min-w-0 items-center gap-2.5">
			<span className="font-mono text-xs uppercase tracking-wide text-muted-foreground">
				{label}
			</span>
			<span className="text-sm font-medium tabular-nums">{percent}%</span>
			<Sparkline values={history} />
		</div>
	);
}

function HostRow({ host }: { host: HostStats }) {
	return (
		<div className="border-b border-border/60 py-2.5 last:border-b-0 first:pt-0 last:pb-0">
			<div className="flex items-baseline justify-between gap-3">
				<p className="truncate text-sm font-medium" title={host.host}>
					{host.host}
				</p>
				{host.available ? (
					<span className="shrink-0 font-mono text-xs text-muted-foreground">
						v{host.server_version}
					</span>
				) : (
					<span className="shrink-0 text-xs font-medium text-feedback-danger-foreground">
						Unreachable
					</span>
				)}
			</div>
			<p
				className="truncate text-xs text-muted-foreground"
				title={host.available ? undefined : host.error}
			>
				{host.available
					? `${host.ncpu} CPUs · ${formatBytes(host.mem_total)} · ${host.containers_running} running / ${host.containers_stopped} stopped`
					: (host.error ?? "Host could not be reached")}
			</p>
		</div>
	);
}

export function DashboardHeader({
	totalContainers,
	partial,
	loading,
	stats,
	statsPending,
	systemHistory,
	hostsStats,
}: DashboardHeaderProps) {
	const multiHost = hostsStats !== undefined && hostsStats.length > 1;
	const containerCount = totalContainers === undefined
		? "Inventory unavailable"
		: `${totalContainers} ${totalContainers === 1 ? "container" : "containers"}`;
	const hostInfo = stats?.hostInfo;

	return (
		<div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between sm:gap-8">
			<div className="min-w-0">
				<h1 className="text-2xl font-semibold tracking-tight">Containers</h1>
				{loading ? (
					<Skeleton className="mt-2 h-5 w-56 max-w-full" />
				) : (
				<div className="mt-1 truncate text-base/6 text-muted-foreground sm:text-sm/6">
					{partial ? (
						totalContainers === undefined ? containerCount : `${containerCount} on reachable hosts`
					) : multiHost ? (
						<>
							{containerCount} across{" "}
							<Popover>
								<PopoverTrigger className="inline-flex items-center gap-0.5 rounded-sm underline decoration-dotted underline-offset-4 hover:text-foreground">
									{hostsStats.length} hosts
									<ChevronDownIcon className="size-3.5 shrink-0" />
								</PopoverTrigger>
								<PopoverContent align="start" className="w-80 p-3">
									{hostsStats.map((host) => (
										<HostRow key={host.host} host={host} />
									))}
								</PopoverContent>
							</Popover>
							{hostInfo && ` · VPS Monitor on ${hostInfo.hostname}`}
						</>
					) : (
						<>
							{containerCount}
							{hostInfo && ` on ${hostInfo.hostname} · ${hostInfo.platform} ${hostInfo.kernelVersion}`}
						</>
					)}
				</div>
				)}
			</div>

			{statsPending ? (
				<div aria-busy="true" aria-label="System stats" role="group" className="flex gap-5">
					<span className="sr-only">Loading system stats…</span>
					<Skeleton className="h-8 w-24" />
					<Skeleton className="h-8 w-24" />
				</div>
			) : stats && (
			<div className="flex shrink-0 items-center gap-5 sm:gap-6">
				<Vital
					label="CPU"
					percent={Math.round(stats.usage.cpuPercent)}
					history={systemHistory.map((sample) => sample.cpuPercent)}
				/>
				<span className="h-8 w-px bg-border" aria-hidden="true" />
				<Vital
					label="Mem"
					percent={Math.round(stats.usage.memoryPercent)}
					history={systemHistory.map((sample) => sample.memoryPercent)}
				/>
			</div>
			)}
		</div>
	);
}
