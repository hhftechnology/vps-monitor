import { Button } from "@/components/ui/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuRadioGroup,
	DropdownMenuRadioItem,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ChevronDownIcon } from "@/components/ui/icons";

import type { StateCounts } from "./container-utils";
import {
	DEFAULT_STATE_FILTER,
	REMOVED_STATE,
	toTitleCase,
} from "./container-utils";

interface ContainersStateFilterProps {
	stateCounts: StateCounts | undefined;
	stateFilter: string;
	onStateFilterChange: (value: string) => void;
	className?: string;
}

const STATES: {
	state: keyof StateCounts;
	label: string;
	countClass?: string;
}[] = [
	{ state: "running", label: "Running" },
	{ state: "exited", label: "Exited" },
	{ state: "paused", label: "Paused" },
	{
		state: "restarting",
		label: "Restarting",
		countClass: "text-feedback-warning-foreground",
	},
	{
		state: "dead",
		label: "Dead",
		countClass: "text-feedback-danger-foreground",
	},
	{ state: REMOVED_STATE, label: "Removed" },
];

export function ContainersStateFilter({
	stateCounts,
	stateFilter,
	onStateFilterChange,
	className,
}: ContainersStateFilterProps) {
	const total = stateCounts
		? Object.values(stateCounts).reduce((sum, count) => sum + count, 0)
		: undefined;
	const isAll = stateFilter === "all";
	const activeCount = isAll ? total : stateCounts?.[stateFilter as keyof StateCounts];

	return (
		<DropdownMenu>
			<DropdownMenuTrigger asChild>
				<Button
					variant="outline"
					data-active={stateFilter !== DEFAULT_STATE_FILTER}
					className={className}
				>
					{isAll ? "All states" : toTitleCase(stateFilter)}
					<span className="tabular-nums text-muted-foreground">
						{activeCount ?? "—"}
					</span>
					<ChevronDownIcon className="size-4 shrink-0 text-muted-foreground" />
				</Button>
			</DropdownMenuTrigger>
			<DropdownMenuContent align="end" className="w-52">
				<DropdownMenuRadioGroup
					value={stateFilter}
					onValueChange={onStateFilterChange}
				>
					<DropdownMenuRadioItem value="all">
						<span className="flex-1">All states</span>
						<span className="tabular-nums text-muted-foreground">{total ?? "—"}</span>
					</DropdownMenuRadioItem>

					<DropdownMenuSeparator />

					{STATES.map((entry) => {
						const count = stateCounts?.[entry.state];
						// An empty state is not worth an entry, unless it is the one
						// currently filtered on.
						if (count === 0 && stateFilter !== entry.state) {
							return null;
						}

						return (
							<DropdownMenuRadioItem key={entry.state} value={entry.state}>
								<span className="flex-1">{entry.label}</span>
								<span
									className={`tabular-nums ${entry.countClass ?? "text-muted-foreground"}`}
								>
									{count ?? "—"}
								</span>
							</DropdownMenuRadioItem>
						);
					})}
				</DropdownMenuRadioGroup>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
