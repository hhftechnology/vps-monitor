import type { ReactNode } from "react";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { RefreshCcwIcon } from "@/components/ui/icons";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/design-system/components/Skeleton";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@/components/ui/table";
import type { HostError } from "@/features/containers/types";

export interface ResourceColumn<T> {
	header: string;
	cell: (item: T) => ReactNode;
}

interface ResourcePageProps<T> {
	title: string;
	items: T[];
	hostErrors: HostError[];
	isLoading: boolean;
	error: Error | null;
	isFetching: boolean;
	onRefresh: () => void;
	columns: ResourceColumn<T>[];
	rowKey: (item: T) => string;
	filterText: (item: T) => string;
}

export function ResourcePage<T>({
	title,
	items,
	hostErrors,
	isLoading,
	error,
	isFetching,
	onRefresh,
	columns,
	rowKey,
	filterText,
}: ResourcePageProps<T>) {
	const [filter, setFilter] = useState("");

	const filtered = useMemo(() => {
		const query = filter.trim().toLowerCase();
		if (!query) return items;
		return items.filter((item) =>
			filterText(item).toLowerCase().includes(query),
		);
	}, [items, filter, filterText]);

	return (
		<div className="w-full space-y-4">
			<div className="flex items-center justify-between gap-4">
				<h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
				<Button
					variant="ghost"
					size="sm"
					onClick={onRefresh}
					className="h-9 shrink-0"
					aria-label={`Refresh ${title.toLowerCase()}`}
				>
					<RefreshCcwIcon
						className={`size-4 ${isFetching ? "animate-spin" : ""}`}
					/>
				</Button>
			</div>

			{hostErrors.map((hostError) => (
				<p key={hostError.host} className="text-sm text-muted-foreground">
					Could not reach host "{hostError.host}": {hostError.message}
				</p>
			))}

			<Input
				placeholder={`Filter ${title.toLowerCase()}...`}
				value={filter}
				onChange={(event) => setFilter(event.target.value)}
				aria-label={`Filter ${title.toLowerCase()}`}
				className="max-w-sm"
			/>

			{isLoading ? (
				<div role="status" aria-busy="true" className="space-y-2">
					<span className="sr-only">Loading {title.toLowerCase()}…</span>
					{[0, 1, 2].map((row) => <Skeleton key={row} className="h-12 w-full" />)}
				</div>
			) : error && items.length === 0 ? (
				<div role="alert" className="space-y-3">
					<p className="text-sm text-destructive">Failed to load {title.toLowerCase()}. {error.message}</p>
					<Button variant="outline" onClick={onRefresh}>Retry</Button>
				</div>
			) : (
				<div className="rounded-md border">
					<Table>
						<TableHeader>
							<TableRow>
								{columns.map((column) => (
									<TableHead key={column.header}>{column.header}</TableHead>
								))}
							</TableRow>
						</TableHeader>
						<TableBody>
							{filtered.length === 0 ? (
								<TableRow>
									<TableCell
										colSpan={columns.length}
										className="py-8 text-center text-muted-foreground"
									>
										{filter.trim() ? (
										    <Button variant="ghost" onClick={() => setFilter("")}>No matches. Clear filter</Button>
										) : hostErrors.length ? (
										    <Button variant="outline" onClick={onRefresh}>Retry hosts</Button>
										) : `No ${title.toLowerCase()} found.`}
									</TableCell>
								</TableRow>
							) : (
								filtered.map((item) => (
									<TableRow key={rowKey(item)}>
										{columns.map((column) => (
											<TableCell key={column.header}>
												{column.cell(item)}
											</TableCell>
										))}
									</TableRow>
								))
							)}
						</TableBody>
					</Table>
				</div>
			)}
		</div>
	);
}
