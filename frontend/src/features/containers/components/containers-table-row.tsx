import { Checkbox } from "@/design-system/components/Checkbox";
import { CopyButton } from "@/components/ui/copy-button";
import { selectionKey } from "./bulk-actions";
import { Link } from "@tanstack/react-router";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
	EllipsisVerticalIcon,
	FileTextIcon,
	PlayIcon,
	RotateCwIcon,
	SquareIcon,
	Trash2Icon,
} from "@/components/ui/icons";
import { Spinner } from "@/components/ui/spinner";
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "@/components/ui/tooltip";
import type { ColumnId } from "../hooks/use-table-columns";
import type { ContainerInfo, ContainerStatsMap } from "../types";
import type { RemovedContainerInfo } from "./container-utils";
import {
	formatBytes,
	formatContainerName,
	formatCreatedDate,
	formatImageName,
	formatRelativeCreated,
	getContainerUrlIdentifier,
	getSystemdUnit,
	isCoolifyManaged,
	isRemovedContainer,
	splitContainerStatus,
} from "./container-utils";
import {
	cellClass,
	MetricsCell,
	PortsCell,
	StatusCell,
} from "./containers-table-cells";

export interface ContainerRowCallbacks {
	onStart: (container: ContainerInfo) => void;
	onStop: (container: ContainerInfo) => void;
	onRestart: (container: ContainerInfo) => void;
	onDelete: (container: ContainerInfo) => void;
	onViewLogs: (container: ContainerInfo) => void;
    onViewStats: (container: ContainerInfo) => void;
    selectedIds: string[];
    onToggleSelect: (key: string) => void;
	onPurgeHistory: (container: RemovedContainerInfo) => void;
}

// States where the container is not doing anything. Paused and dead are left
// out on purpose: paused is a deliberate, current state, and dead is a fault
// worth noticing rather than fading.
const DORMANT_STATES = new Set(["exited", "created"]);

function RowActions({
	container,
	busy,
	isReadOnly,
	onStart,
	onStop,
	onRestart,
	onDelete,
	onViewStats,
	onViewLogs,
	onPurgeHistory,
}: ContainerRowCallbacks & {
	container: ContainerInfo;
	busy: boolean;
	isReadOnly: boolean;
}) {
	const state = container.state.toLowerCase();
	const systemdUnit = getSystemdUnit(container.labels);

	if (isRemovedContainer(container)) {
		return (
			<>
				<Tooltip>
					<TooltipTrigger asChild>
						<Button variant="ghost" size="icon-sm" asChild>
							<Link
								to="/containers/$containerId/logs"
								params={{
									containerId: getContainerUrlIdentifier(container),
								}}
								search={{ host: container.host }}
								aria-label={`Stored logs for ${formatContainerName(container.names)}`}
							>
								<FileTextIcon className="size-4" />
							</Link>
						</Button>
					</TooltipTrigger>
					<TooltipContent>Stored logs</TooltipContent>
				</Tooltip>
				<Tooltip>
					<TooltipTrigger asChild>
						<Button
							variant="ghost"
							size="icon-sm"
							onClick={() => onPurgeHistory(container)}
							disabled={isReadOnly}
							aria-label={`Delete stored logs for ${formatContainerName(container.names)}`}
							className="text-muted-foreground hover:text-destructive"
						>
							<Trash2Icon className="size-4" />
						</Button>
					</TooltipTrigger>
					<TooltipContent>
						{isReadOnly
							? "Delete stored logs (read-only mode)"
							: "Delete stored logs"}
					</TooltipContent>
				</Tooltip>
			</>
		);
	}

	return (
		<>
			<Tooltip>
				<TooltipTrigger asChild>
					<Button
						variant="ghost"
						size="icon-sm"
						onClick={() => onViewLogs(container)}
						aria-label={`Logs for ${formatContainerName(container.names)}`}
					>
						<FileTextIcon className="size-4" />
					</Button>
				</TooltipTrigger>
				<TooltipContent>Logs</TooltipContent>
			</Tooltip>

			<DropdownMenu>
				<DropdownMenuTrigger asChild>
					<Button
						variant="ghost"
						size="icon-sm"
						disabled={busy}
						aria-label={`Actions for ${formatContainerName(container.names)}`}
					>
						{busy ? (
							<Spinner className="size-4" />
						) : (
							<EllipsisVerticalIcon className="size-4" />
						)}
					</Button>
				</DropdownMenuTrigger>
				<DropdownMenuContent align="end" className="w-48">
                    <DropdownMenuItem onClick={() => onViewStats(container)}>Stats and history</DropdownMenuItem>
					{isReadOnly ? (
						<DropdownMenuLabel className="text-muted-foreground">
							Read-only mode
						</DropdownMenuLabel>
					) : (
						systemdUnit && (
							<DropdownMenuLabel className="font-normal text-muted-foreground">
								Managed by {systemdUnit}
							</DropdownMenuLabel>
						)
					)}
					{state === "running" ? (
						<DropdownMenuItem
							disabled={isReadOnly || Boolean(systemdUnit)}
							onClick={() => onStop(container)}
						>
							<SquareIcon className="size-4" />
							Stop
						</DropdownMenuItem>
					) : (
						<DropdownMenuItem
							disabled={isReadOnly}
							onClick={() => onStart(container)}
						>
							<PlayIcon className="size-4" />
							Start
						</DropdownMenuItem>
					)}
					<DropdownMenuItem
						disabled={isReadOnly || Boolean(systemdUnit)}
						onClick={() => onRestart(container)}
					>
						<RotateCwIcon className="size-4" />
						Restart
					</DropdownMenuItem>
					<DropdownMenuSeparator />
					<DropdownMenuItem
						variant="destructive"
						disabled={isReadOnly}
						onClick={() => onDelete(container)}
					>
						<Trash2Icon className="size-4" />
						Remove container
					</DropdownMenuItem>
				</DropdownMenuContent>
			</DropdownMenu>
		</>
	);
}

export function ContainerRow({
	container,
	stats,
	history,
	busy,
	isReadOnly,
	hiddenColumns,
	indented,
	...callbacks
}: ContainerRowCallbacks & {
	container: ContainerInfo;
	stats: ContainerStatsMap[string] | undefined;
	history: number[];
	busy: boolean;
	isReadOnly: boolean;
	hiddenColumns: ReadonlySet<ColumnId>;
	/** Set under a project group, so the name lines up with the project's. */
	indented: boolean;
}) {
	const removed = isRemovedContainer(container);
	const { label, duration, exitCode } = splitContainerStatus(container);
	const name = formatContainerName(container.names);
	const shortImage = formatImageName(container.image);
	const isDormant =
		removed || DORMANT_STATES.has(container.state.toLowerCase());

	return (
		<tr
			className={`border-b border-border/60 hover:bg-muted/40 ${isDormant ? "text-muted-foreground" : ""}`}
		>
			{/* The usage cell already makes the row two lines, so the image is
			    free here. */}
			<td className={cellClass}>
				<div
					className={`flex min-w-0 flex-col gap-1 ${indented ? "pl-6" : ""}`}
				>
					<div className="flex min-w-0 items-center gap-2">
						{!removed && !isReadOnly && <Checkbox aria-label={`Select ${name}`} checked={callbacks.selectedIds.includes(selectionKey(container))} onCheckedChange={() => callbacks.onToggleSelect(selectionKey(container))} />}
                        <Link
                            to="/containers/$containerId/logs"
							params={{ containerId: getContainerUrlIdentifier(container) }}
							search={{ host: container.host }}
							className="truncate font-medium hover:underline"
						>
							{name}
						</Link>
						{isCoolifyManaged(container.labels) && (
							<Badge className="h-4 shrink-0 border-0 bg-decorative-purple-background/50 px-1.5 text-[0.625rem] text-decorative-purple-foreground">
								Coolify
							</Badge>
						)}
						{container.platform === "dokploy" && (
							<Badge className="h-4 shrink-0 border-0 bg-decorative-sky-background/50 px-1.5 text-[0.625rem] text-decorative-sky-foreground">
								Dokploy
							</Badge>
						)}
						{container.image_update?.status === "available" && (
							<Badge
								title="The registry has a newer image for this tag"
								className="h-4 shrink-0 border-0 bg-feedback-warning-background/50 px-1.5 text-[0.625rem] text-feedback-warning-foreground"
							>
								Update
							</Badge>
						)}
					</div>
					<div className="flex items-center gap-1">
                    <CopyButton value={container.image} label={`Copy ${container.image}`} className="size-5 p-0" />
                    {shortImage === container.image ? (
						<span className="truncate text-xs text-muted-foreground">
							{shortImage}
						</span>
					) : (
						<Tooltip>
							<TooltipTrigger asChild>
								<span className="truncate text-xs text-muted-foreground">
									{shortImage}
								</span>
							</TooltipTrigger>
							<TooltipContent className="max-w-md break-all">
								{container.image}
							</TooltipContent>
						</Tooltip>
					)}
                    </div>
				</div>
			</td>

			{!hiddenColumns.has("host") && (
				<td
					className={`${cellClass} hidden text-muted-foreground md:table-cell`}
				>
					<div className="truncate" title={container.host}>
						{container.host}
					</div>
				</td>
			)}

			{!hiddenColumns.has("status") && (
				<td className={cellClass}>
					<StatusCell container={container} label={label} exitCode={exitCode} />
				</td>
			)}

			{!hiddenColumns.has("uptime") && (
				<td
					className={`${cellClass} hidden text-muted-foreground md:table-cell`}
				>
					{duration ?? "—"}
				</td>
			)}

			{!hiddenColumns.has("created") && (
				<td
					className={`${cellClass} hidden text-muted-foreground tabular-nums lg:table-cell`}
				>
					<span title={formatCreatedDate(container.created)}>
						{formatRelativeCreated(container.created)}
					</span>
				</td>
			)}

			{!hiddenColumns.has("ports") && (
				<td className={`${cellClass} hidden lg:table-cell`}>
					<PortsCell ports={container.ports ?? []} />
				</td>
			)}

			{!hiddenColumns.has("usage") && (
				<td className={`${cellClass} hidden sm:table-cell`}>
					{removed ? (
						<span className="font-mono text-xs text-muted-foreground">
							{container.storedBytes > 0
								? `${formatBytes(container.storedBytes)} stored`
								: "—"}
						</span>
					) : container.state.toLowerCase() !== "running" ? (
						<span className="text-muted-foreground">—</span>
					) : (
						<MetricsCell stats={stats} history={history} />
					)}
				</td>
			)}

			<td className={cellClass}>
				<div className="flex items-center justify-end gap-0.5">
					<RowActions
						container={container}
						busy={busy}
						isReadOnly={isReadOnly}
						{...callbacks}
					/>
				</div>
			</td>
		</tr>
	);
}
