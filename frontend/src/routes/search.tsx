import { createFileRoute } from "@tanstack/react-router";
import { Button } from "@/design-system/components/Button";
import { Skeleton } from "@/design-system/components/Skeleton";
import { AppHeader } from "@/components/app-header";
import { LogViewer } from "@/features/containers/components/log-viewer/log-viewer";
import { useUrlLogViewState } from "@/features/containers/components/log-viewer/use-log-view-state";
import { useHistoryStatus } from "@/features/containers/hooks/use-history-status";
import { requireAuthIfEnabled } from "@/lib/auth-guard";

export const Route = createFileRoute("/search")({
	beforeLoad: async () => {
		await requireAuthIfEnabled();
	},
	component: SearchLogsPage,
});

function SearchLogsPage() {
	const logViewState = useUrlLogViewState();
	const { data: historyStatus, isPending, isError, refetch } = useHistoryStatus();
	const isHistoryEnabled = historyStatus?.enabled === true;

	// Same app-shell layout as the stack logs page.
	return (
		<div className="isolate flex min-h-dvh flex-col bg-background lg:h-dvh lg:min-h-0 lg:overflow-hidden">
			<AppHeader />
			<main className="app-width flex w-full flex-1 flex-col px-4 py-8 sm:px-6 lg:min-h-0 lg:overflow-y-auto lg:px-8">
				<header>
					<h1 className="truncate text-2xl font-semibold tracking-tight">
						Search logs
					</h1>
					<p className="mt-1 text-base/6 text-muted-foreground sm:text-sm/6">
						Stored logs from every container, merged into one timeline.
					</p>
				</header>

				{isPending ? (
					<section aria-label="Stored logs" aria-busy="true" className="mt-6 space-y-4">
						<span className="sr-only">Checking log persistence…</span>
						<Skeleton className="h-9 w-full max-w-md" />
						<Skeleton className="h-4 w-3/4" />
						<Skeleton className="h-4 w-1/2" />
					</section>
				) : isError || typeof historyStatus?.enabled !== "boolean" ? (
					<div role="alert" className="mt-6 space-y-3">
						<p className="text-content-danger">Could not check log persistence.</p>
						<Button appearance="secondary" onClick={() => void refetch()}>Retry</Button>
					</div>
				) : isHistoryEnabled ? (
					<section className="mt-6 flex flex-col lg:min-h-0 lg:flex-1">
						<LogViewer
							variant="page"
							containerName="All containers"
							viewState={logViewState}
							history={{}}
							historyOnly
						/>
					</section>
				) : (
					<p className="mt-6 max-w-prose text-base/6 text-muted-foreground sm:text-sm/6">
						Log persistence is off. An administrator can enable it in Settings under Log storage.
					</p>
				)}
			</main>
		</div>
	);
}
