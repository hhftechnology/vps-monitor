import { Button } from "@/design-system/components/Button";
import { Skeleton } from "@/design-system/components/Skeleton";
import { ContainerDetailsSheet } from "./container-details-sheet";
import { BulkActions, selectionKey } from "./bulk-actions";
import { useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useState } from "react";

import type { GetContainersResponse } from "../api/get-containers";
import { useContainerActions } from "../hooks/use-container-actions";
import { useCollapsedGroups } from "../hooks/use-collapsed-groups";
import { useCollectionHealth } from "../hooks/use-collection-health";
import { useContainerStats } from "../hooks/use-container-stats";
import { useContainersDashboardUrlState } from "../hooks/use-containers-dashboard-url-state";
import { useDeleteHistoryContainer } from "../hooks/use-delete-history-container";
import { useHistoryContainers } from "../hooks/use-history-containers";
import { useHistoryStatus } from "../hooks/use-history-status";
import { useHostsStats } from "../hooks/use-hosts-stats";
import { useLiveContainersQuery } from "../hooks/use-live-containers-query";
import { useSystemUsageHistory } from "../hooks/use-stats-history";
import { useSystemStats } from "../hooks/use-system-stats";
import { useTableColumns } from "../hooks/use-table-columns";
import type { ContainerInfo, ContainerStatsMap } from "../types";
import { collectionProblems } from "./collection-health";
import { ConfirmActionDialog } from "./confirm-action-dialog";
import {
	countContainerStates,
	DEFAULT_STATE_FILTER,
	getContainerUrlIdentifier,
	groupByCompose,
	REMOVED_STATE,
	selectVisibleContainers,
	sortContainers,
	synthesizeRemovedContainers,
} from "./container-utils";
import { ContainersLogsSheet } from "./containers-logs-sheet";
import { ContainersPagination } from "./containers-pagination";
import { ContainersTable } from "./containers-table";
import { ContainersToolbar } from "./containers-toolbar";
import { DashboardHeader } from "./dashboard-header";
import type { PurgeHistoryTarget } from "./purge-history-dialog";
import { PurgeHistoryDialog } from "./purge-history-dialog";

// A stable fallback, so memos keyed on the list don't rerun while it loads.
const NO_CONTAINERS: ContainerInfo[] = [];
const NO_STATS: ContainerStatsMap = {};

export function ContainersDashboard() {
	const queryClient = useQueryClient();
	const { data, error, isError, isFetching, isLoading, dataUpdatedAt, refetch } =
		useLiveContainersQuery();
	const stats = useSystemStats();
	const systemStats = stats.data;
	const systemHistory = useSystemUsageHistory(systemStats?.usage);
	const { statsMap, statsHistory } = useContainerStats();

	const containers = data?.containers ?? NO_CONTAINERS;
	const isReadOnly = !data || isError || data.readOnly;
	const hosts = data?.hosts ?? [];
	const hostErrors = data?.hostErrors ?? [];
	const { data: hostsStatsData } = useHostsStats(hosts.length > 1);
	const { data: collectionHealth } = useCollectionHealth();
	const collectionIssues = useMemo(
		() => collectionProblems(collectionHealth, { includeHosts: false }),
		[collectionHealth],
	);

	// Containers that were removed but still have stored logs show up as an extra
	// dashboard state. Without log persistence there is nothing to synthesize.
	const history = useHistoryStatus();
	const isHistoryEnabled = history.data?.enabled === true;
	const stored = useHistoryContainers(isHistoryEnabled);
	const storedContainers = stored.data;
	const removedContainers = useMemo(
		() =>
			isHistoryEnabled && storedContainers
				? synthesizeRemovedContainers(storedContainers, containers)
				: [],
		[isHistoryEnabled, storedContainers, containers],
	);

	const {
		searchTerm,
		setSearchTerm,
		stateFilter,
		setStateFilter,
		hostFilter,
		setHostFilter,
		sortKey,
		sortDirection,
		setSort,
		groupBy,
		setGroupBy,
		dateRange,
		setDateRange,
		clearDateRange,
		pageSize,
		setPageSize,
		page,
		setPage,
	} = useContainersDashboardUrlState();
	const { hiddenColumns, toggleColumn } = useTableColumns();
	const { collapsedGroups, toggleGroup, setCollapsedGroups } =
		useCollapsedGroups();
	const [selectedContainer, setSelectedContainer] =
		useState<ContainerInfo | null>(null);
	const [details, setDetails] = useState<ContainerInfo | null>(null);
    const [selection, setSelection] = useState<string[]>([]);
    const toggle = (key: string) => setSelection(prev => prev.includes(key) ? prev.filter(id => id !== key) : [...prev, key]);
    const [isLogsSheetOpen, setIsLogsSheetOpen] = useState(false);
	const [purgeTarget, setPurgeTarget] = useState<PurgeHistoryTarget | null>(
		null,
	);
	const purgeHistory = useDeleteHistoryContainer();

	const {
		pendingActions,
		pendingComposeActions,
		confirmAction,
		isConfirmActionPending,
		startContainerAction,
		stopContainerAction,
		restartContainerAction,
		deleteContainerAction,
		composeAction,
		confirmPendingAction,
		handleConfirmDialogOpenChange,
	} = useContainerActions(refetch);

	const matchesFilters = useMemo(() => {
		const normalizedSearch = searchTerm.trim().toLowerCase();

		return (
			container: ContainerInfo,
			options: { includeStateFilter?: boolean } = {},
		) => {
			const matchesSearch =
				!normalizedSearch ||
				container.id.toLowerCase().startsWith(normalizedSearch) ||
				container.image.toLowerCase().includes(normalizedSearch) ||
				container.names.some((name) =>
					name.toLowerCase().includes(normalizedSearch),
				);

			const matchesHost = hostFilter === "all" || container.host === hostFilter;

			const containerDate = new Date(container.created * 1000);
			const matchesDateRange =
				!dateRange ||
				(dateRange.from &&
					dateRange.to &&
					containerDate >= dateRange.from &&
					containerDate <= dateRange.to) ||
				(dateRange.from && !dateRange.to && containerDate >= dateRange.from) ||
				(!dateRange.from && dateRange.to && containerDate <= dateRange.to);

			const matchesState = options.includeStateFilter
				? stateFilter === "all" || container.state.toLowerCase() === stateFilter
				: true;

			return matchesSearch && matchesHost && matchesDateRange && matchesState;
		};
	}, [searchTerm, hostFilter, dateRange, stateFilter]);

	// Keeps non-usage sorts from re-running on every stats tick.
	const sortStats =
		sortKey === "cpu" || sortKey === "memory" ? statsMap : NO_STATS;

	const filteredContainers = useMemo(() => {
		const filtered = selectVisibleContainers(
			containers,
			removedContainers,
			stateFilter,
		).filter((container) =>
			matchesFilters(container, { includeStateFilter: true }),
		);

		return sortContainers(filtered, sortKey, sortDirection, sortStats);
	}, [
		containers,
		removedContainers,
		stateFilter,
		matchesFilters,
		sortKey,
		sortDirection,
		sortStats,
	]);

	const totalPages =
		filteredContainers.length === 0
			? 1
			: Math.ceil(filteredContainers.length / pageSize);

	const removedView = stateFilter === REMOVED_STATE;
	const historyQuery = isHistoryEnabled ? stored : history;
	const waitingForHistory = removedView && historyQuery.isPending;
	const historyFailed = removedView && historyQuery.isError;
	const unavailable = hostErrors.length > 0 && (hostFilter === "all"
		? hostErrors.length >= hosts.length
		: hostErrors.some((issue) => issue.host === hostFilter));
	const inventoryPending = isLoading || (Boolean(data) && waitingForHistory);
	const inventoryFailed = !data && isError;
	// An incomplete response cannot establish that a bookmarked page is invalid.
	const canClamp = Boolean(data) && !isError && !waitingForHistory && !historyFailed &&
		hostErrors.length === 0 && groupBy !== "compose";

	useEffect(() => {
		if (canClamp && page > totalPages) {
			setPage(totalPages);
		}
	}, [canClamp, page, totalPages, setPage]);

	const startIndex = filteredContainers.length ? (page - 1) * pageSize + 1 : 0;
	const endIndex = filteredContainers.length
		? Math.min(page * pageSize, filteredContainers.length)
		: 0;

	const pageItems = useMemo(() => {
		const offset = (page - 1) * pageSize;
		return filteredContainers.slice(offset, offset + pageSize);
	}, [filteredContainers, page, pageSize]);

	// Groups span the whole list: paging would split a project across pages.
	const groupedItems = useMemo(() => {
		if (groupBy !== "compose") {
			return null;
		}
		return groupByCompose(filteredContainers);
	}, [filteredContainers, groupBy]);

	// Filter by host, search, and date - but NOT by state filter
	// This way state counts reflect the current host selection
	const stateCounts = useMemo(
		() =>
			countContainerStates(containers, removedContainers, (container) =>
				Boolean(matchesFilters(container, { includeStateFilter: false })),
			),
		[containers, removedContainers, matchesFilters],
	);

	// Grouping is a view preference, not a filter: it never hides a row.
	const hasActiveFilters =
		searchTerm.trim() !== "" ||
		stateFilter !== DEFAULT_STATE_FILTER ||
		hostFilter !== "all" ||
		dateRange !== undefined;

	const clearFilters = useCallback(() => {
		setSearchTerm("");
		setStateFilter(DEFAULT_STATE_FILTER);
		setHostFilter("all");
		clearDateRange();
	}, [setSearchTerm, setStateFilter, setHostFilter, clearDateRange]);

	// Read the open container from the live list so a crash or restart shows
	// in the sheet. A removed one keeps its last known state.
	const sheetContainer =
		(selectedContainer &&
			containers.find(
				(c) =>
					c.id === selectedContainer.id && c.host === selectedContainer.host,
			)) ??
		selectedContainer;

	const handleViewLogs = (container: ContainerInfo) => {
		setSelectedContainer(container);
		setIsLogsSheetOpen(true);
	};

	const handleLogsSheetOpenChange = (open: boolean) => {
		setIsLogsSheetOpen(open);
		if (!open) {
			setSelectedContainer(null);
		}
	};

	const handleConfirmPurge = () => {
		if (!purgeTarget) return;
		purgeHistory.mutate(
			{ name: purgeTarget.name, host: purgeTarget.host },
			{ onSettled: () => setPurgeTarget(null) },
		);
	};

	const handleContainerRecreated = async (newContainerId: string) => {
		await queryClient.refetchQueries({
			queryKey: ["containers"],
			exact: false,
		});

		const updatedData = queryClient.getQueryData<GetContainersResponse>([
			"containers",
		]);
		const newContainer = updatedData?.containers?.find(
			(c) => c.id === newContainerId,
		);

		if (newContainer) {
			setSelectedContainer(newContainer);
		}
	};

	return (
		<div className="w-full min-w-0">
			<DashboardHeader
				totalContainers={data && !unavailable ? containers.length : undefined}
				partial={hostErrors.length > 0}
				loading={isLoading}
				stats={systemStats}
				statsPending={stats.isPending}
				systemHistory={systemHistory}
				hostsStats={hostsStatsData?.hosts}
			/>

			{stats.isError && (
				<div role="alert" className="mt-4 flex flex-wrap items-center gap-3 text-sm text-feedback-warning-foreground">
					{systemStats
						? `Refresh failed. System stats last updated at ${new Date(stats.dataUpdatedAt).toLocaleTimeString()}.`
						: "System stats are unavailable."}
					<Button appearance="secondary" onClick={() => void stats.refetch()}>Retry system stats</Button>
				</div>
			)}
			{data && isError && (
				<p role="alert" className="mt-4 text-sm text-feedback-warning-foreground">
					Refresh failed. Showing containers from {new Date(dataUpdatedAt).toLocaleTimeString()}.
					Refresh to see current status.
				</p>
			)}

			{hostErrors.length > 0 && (
				<div className="mt-6 rounded-lg border border-feedback-warning-highlight/40 bg-feedback-warning-background/25 px-4 py-3">
					<p className="text-base font-medium sm:text-sm">
						{hostErrors.length === 1
							? "A host could not be reached"
							: `${hostErrors.length} hosts could not be reached`}
					</p>
					{hostErrors.map((hostError) => (
						<p
							key={hostError.host}
							className="mt-1 text-base text-muted-foreground sm:text-sm"
						>
							<span className="font-mono">{hostError.host}</span> —{" "}
							{hostError.message ||
								"Containers from this host could not be loaded."}
						</p>
					))}
				</div>
			)}

			{/* Unreachable hosts already have the banner above. */}
			{collectionIssues.length > 0 && (
				<div className="mt-6 rounded-lg border border-feedback-warning-highlight/40 bg-feedback-warning-background/25 px-4 py-3">
					<p className="text-base font-medium sm:text-sm">
						Log collection is degraded
					</p>
					{collectionIssues.map((issue) => (
						<p
							key={issue}
							className="mt-1 text-base text-muted-foreground sm:text-sm"
						>
							{issue}
						</p>
					))}
					<p className="mt-1 text-base text-muted-foreground sm:text-sm">
						Details are under{" "}
						<Link
							to="/settings"
							className="underline underline-offset-4 hover:text-foreground"
						>
							Settings
						</Link>{" "}
						→ Collection health.
					</p>
				</div>
			)}

			<section className="mt-8" aria-label="Container inventory" aria-busy={inventoryPending}>
				{inventoryPending ? (
					<div className="flex flex-wrap gap-3">
						<Skeleton className="h-8 w-full max-w-sm" />
						<Skeleton className="h-8 w-32 sm:ml-auto" />
						<Skeleton className="h-8 w-24" />
					</div>
				) : data && (
				<ContainersToolbar
					searchTerm={searchTerm}
					onSearchChange={setSearchTerm}
					hostFilter={hostFilter}
					onHostFilterChange={setHostFilter}
					availableHosts={hosts}
					groupBy={groupBy}
					onGroupByChange={setGroupBy}
					onCollapseAllGroups={() =>
						setCollapsedGroups(
							groupedItems?.map((group) => group.project) ?? [],
						)
					}
					onExpandAllGroups={() => setCollapsedGroups([])}
					hiddenColumns={hiddenColumns}
					onToggleColumn={toggleColumn}
					dateRange={dateRange}
					onDateRangeChange={setDateRange}
					onDateRangeClear={clearDateRange}
					stateCounts={unavailable || isError ? undefined : stateCounts}
					stateFilter={stateFilter}
					onStateFilterChange={setStateFilter}
					onRefresh={refetch}
					isFetching={isFetching}
				/>
				)}

				<div className="mt-6">
					{!isReadOnly && <BulkActions containers={filteredContainers.filter(c => selection.includes(selectionKey(c)))}
                        onComplete={() => {setSelection([]); void refetch();}} />}
                    <ContainersTable
                        selectedIds={selection}
                        onToggleSelect={toggle}
                        onViewStats={setDetails}
						isLoading={inventoryPending}
						isError={inventoryFailed || historyFailed || (unavailable && !removedView)}
						error={inventoryFailed ? error : historyFailed ? historyQuery.error :
							unavailable ? new Error("Container inventory unavailable for the selected hosts.") : null}
						groupBy={groupBy}
						sortKey={sortKey}
						sortDirection={sortDirection}
						onSortChange={setSort}
						hiddenColumns={hiddenColumns}
						collapsedGroups={collapsedGroups}
						onToggleGroup={toggleGroup}
						emptyMessage={
							stateFilter === REMOVED_STATE
								? "No removed containers with stored logs."
								: containers.length && stateFilter === DEFAULT_STATE_FILTER
									? "No running containers. Choose All states to see stopped containers."
									: "No containers found."
						}
						hasActiveFilters={hasActiveFilters}
						onClearFilters={clearFilters}
						filteredContainers={filteredContainers}
						groupedItems={groupedItems}
						pageItems={pageItems}
						pendingActions={pendingActions}
						pendingComposeActions={pendingComposeActions}
						isReadOnly={isReadOnly}
						statsMap={statsMap}
						statsHistory={statsHistory}
						onStart={startContainerAction}
						onStop={stopContainerAction}
						onRestart={restartContainerAction}
						onDelete={deleteContainerAction}
						onComposeAction={composeAction}
						onViewLogs={handleViewLogs}
						onPurgeHistory={(container) =>
							setPurgeTarget({
								name: getContainerUrlIdentifier(container),
								host: container.host,
								removed: true,
							})
						}
						onRetry={() => {
							if (!inventoryFailed && historyFailed) void historyQuery.refetch();
							else void refetch();
						}}
					/>
				</div>

				{!groupedItems && !inventoryPending && !historyFailed && !unavailable && filteredContainers.length > 0 && (
					<div className="mt-6">
						<ContainersPagination
							totalItems={filteredContainers.length}
							startIndex={startIndex}
							endIndex={endIndex}
							page={page}
							totalPages={totalPages}
							pageSize={pageSize}
							onPageChange={setPage}
							onPageSizeChange={setPageSize}
						/>
					</div>
				)}
			</section>

			<ConfirmActionDialog
				action={confirmAction}
				isPending={isConfirmActionPending}
				onConfirm={() => {
					void confirmPendingAction();
				}}
				onOpenChange={handleConfirmDialogOpenChange}
			/>

			<PurgeHistoryDialog
				target={purgeTarget}
				isPending={purgeHistory.isPending}
				onConfirm={handleConfirmPurge}
				onOpenChange={(open) => {
					if (!open) setPurgeTarget(null);
				}}
			/>

			{details && <ContainerDetailsSheet container={details} host={details.host} isOpen isReadOnly={isReadOnly} onOpenChange={open => { if (!open) setDetails(null); }} />}
            {isLogsSheetOpen && <ContainersLogsSheet
				container={sheetContainer}
				stats={sheetContainer ? statsMap[sheetContainer.id] : undefined}
				history={sheetContainer ? (statsHistory[sheetContainer.id] ?? []) : []}
				hostAddress={
					hosts.find((host) => host.name === sheetContainer?.host)?.host
				}
				isOpen={isLogsSheetOpen}
				isReadOnly={isReadOnly}
				onOpenChange={handleLogsSheetOpenChange}
				onContainerRecreated={handleContainerRecreated}
			/>}
		</div>
	);
}
