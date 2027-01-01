import equal from "fast-deep-equal";
import {
	createParser,
	parseAsInteger,
	parseAsIsoDateTime,
	parseAsString,
	parseAsStringLiteral,
	useQueryStates,
} from "nuqs";
import { useCallback, useMemo } from "react";

import type { DateRange } from "react-day-picker";
import type {
	GroupByOption,
	SortDirection,
	SortKey,
} from "../components/container-utils";
import { DEFAULT_STATE_FILTER, SORT_KEYS } from "../components/container-utils";

const parseAsSortDirection = createParser({
	parse: (value): SortDirection | null => {
		if (value === "asc" || value === "desc") {
			return value;
		}
		return null;
	},
	serialize: (value: SortDirection) => value,
});

const parseAsGroupBy = createParser({
	parse: (value): GroupByOption | null => {
		if (value === "none" || value === "compose") {
			return value;
		}
		return null;
	},
	serialize: (value: GroupByOption) => value,
});

const searchParamsConfig = {
	search: parseAsString.withDefault(""),
	state: parseAsString.withDefault(DEFAULT_STATE_FILTER),
	host: parseAsString.withDefault("all"),
	sort: parseAsSortDirection.withDefault("desc"),
	sortBy: parseAsStringLiteral(SORT_KEYS).withDefault("created"),
	group: parseAsGroupBy.withDefault("none"),
	page: parseAsInteger.withDefault(1),
	pageSize: parseAsInteger.withDefault(10),
	from: parseAsIsoDateTime,
	to: parseAsIsoDateTime,
};

export function hasDashboardParamChanges<T extends object>(current: T, updates: Partial<T>) {
    return (Object.keys(updates) as (keyof T)[]).some(key => !equal(current[key], updates[key]));
}

export function useContainersDashboardUrlState() {
	const [params, updateParams] = useQueryStates(searchParamsConfig, {
		history: "replace",
	});

	const setParams = useCallback((changes: Partial<typeof params>) => {
        if (hasDashboardParamChanges(params, changes)) void updateParams(changes);
    }, [params, updateParams]);

    const {
        search: searchTerm,
		state: stateFilter,
		host: hostFilter,
		sort: sortDirection,
		sortBy: sortKey,
		group: groupBy,
		page,
		pageSize,
		from,
		to,
	} = params;

	// Supports open-ended ranges: from without to, to without from, or both
	const dateRange = useMemo((): DateRange | undefined => {
		if (!from && !to) {
			return undefined;
		}

		return { from: from ?? undefined, to: to ?? undefined };
	}, [from, to]);

	const setSearchTerm = useCallback(
		(value: string) => {
			setParams({
				search: value,
				page: 1,
			});
		},
		[setParams],
	);

	const setStateFilter = useCallback(
		(value: string) => {
			const normalized = value || DEFAULT_STATE_FILTER;
			setParams({
				state: normalized,
				page: 1,
			});
		},
		[setParams],
	);

	const setHostFilter = useCallback(
		(value: string) => {
			const normalized = value || "all";
			setParams({
				host: normalized,
				page: 1,
			});
		},
		[setParams],
	);

	const setSort = useCallback(
		(key: SortKey, direction: SortDirection) => {
			setParams({
				sortBy: key,
				sort: direction,
				page: 1,
			});
		},
		[setParams],
	);

	const setGroupBy = useCallback(
		(value: GroupByOption) => {
			setParams({
				group: value,
				page: 1,
			});
		},
		[setParams],
	);

	const setDateRange = useCallback(
		(range: DateRange | undefined) => {
			setParams({
				from: range?.from ?? null,
				to: range?.to ?? null,
				page: 1,
			});
		},
		[setParams],
	);

	const clearDateRange = useCallback(() => {
		setParams({
			from: null,
			to: null,
			page: 1,
		});
	}, [setParams]);

	const setPage = useCallback(
		(value: number) => {
			setParams({
				page: Math.max(1, Math.floor(value)),
			});
		},
		[setParams],
	);

	const setPageSize = useCallback(
		(value: number) => {
			setParams({
				pageSize: Math.max(1, Math.floor(value)),
				page: 1,
			});
		},
		[setParams],
	);

	return {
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
		page,
		setPage,
		pageSize,
		setPageSize,
	};
}
