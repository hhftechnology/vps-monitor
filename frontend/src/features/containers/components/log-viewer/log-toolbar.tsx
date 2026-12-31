import { Button as ActionButton } from "@/design-system/components/Button";
import { activeControlClass, Button } from "@/components/ui/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
	ArrowDownIcon,
	ArrowDownToLineIcon,
	CheckIcon,
	ChevronLeftIcon,
	ChevronRightIcon,
	DownloadIcon,
	EllipsisVerticalIcon,
	HelpCircleIcon,
	MaximizeIcon,
	MinimizeIcon,
	MinusIcon,
	PauseIcon,
	PlayIcon,
	PlusIcon,
	RefreshCcwIcon,
	SearchIcon,
	SquareIcon,
} from "@/components/ui/icons";
import { Input } from "@/components/ui/input";
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "@/components/ui/tooltip";
import type { LogLevel } from "@/features/containers/api/get-container-logs-parsed";
import { LevelFilterPopover } from "./level-filter-popover";
import { TimeRangeControl } from "./time-range-control";
import { LOG_FONT_SIZES } from "./use-log-font-size";
import type { SearchParsed } from "./use-log-search";
import { LOG_SOURCES, type LogViewState } from "./use-log-view-state";

// What LogViewer hands the toolbar, from its view state and the stream hook.
interface StreamControls {
	viewState: LogViewState;
	searchParsed: SearchParsed;
	// The search box minus its key=value terms: what match navigation and
	// "Hide matching lines" act on.
	freeText: string;
	searchInputRef: React.RefObject<HTMLInputElement | null>;
	excludeMatches: boolean;
	setExcludeMatches: (value: boolean) => void;
	autoScroll: boolean;
	setAutoScroll: (value: boolean) => void;
	availableLogLevels: readonly LogLevel[];
	searchMatches: number[];
	currentMatchIndex: number;
	onPreviousMatch: () => void;
	onNextMatch: () => void;
	sortedPinnedIndices: number[];
	currentPinnedIndex: number;
	onNavigatePins: (offset: 1 | -1) => void;
	isStreaming: boolean;
	isStreamPaused: boolean;
	isReconnecting: boolean;
	isLoadingLogs: boolean;
	bufferedCount: number;
	onToggleStreaming: () => void;
	onTogglePause: () => void;
	onRefresh: () => void;
	onLogLinesChange: (value: string) => void;
	fontSize: number;
	onStepFontSize: (direction: 1 | -1) => void;
	onDownload: (format: "json" | "txt") => void;
	onShowShortcutHelp: () => void;
}

interface LogToolbarProps extends StreamControls {
	totalCount: number;
	filteredCount: number;
	// Reading from the log store instead of the live container: streaming and
	// tail controls make no sense there and are hidden.
	isHistory: boolean;
	// The toggle only appears when the server persists logs and the view has a
	// live counterpart to switch back to.
	showSourceToggle: boolean;
	title: string;
	canFullscreen: boolean;
}

const segmentButtonClass =
	"h-8 rounded-sm px-2.5 text-sm text-muted-foreground shadow-none hover:bg-transparent data-[active=true]:bg-background data-[active=true]:text-foreground data-[active=true]:shadow-xs dark:data-[active=true]:bg-input/60";

/** "3 of 12" plus a pair of steppers — used for both matches and pins. */
function StepNav({
	label,
	disabled,
	onPrevious,
	onNext,
	previousLabel,
	nextLabel,
}: {
	label: string;
	disabled: boolean;
	onPrevious: () => void;
	onNext: () => void;
	previousLabel: string;
	nextLabel: string;
}) {
	return (
		<div className="flex shrink-0 items-center gap-0.5">
			<span className="px-1 text-sm whitespace-nowrap text-muted-foreground tabular-nums">
				{label}
			</span>
			<Button
				variant="ghost"
				size="icon-sm"
				onClick={onPrevious}
				disabled={disabled}
				aria-label={previousLabel}
			>
				<ChevronLeftIcon className="size-4" />
			</Button>
			<Button
				variant="ghost"
				size="icon-sm"
				onClick={onNext}
				disabled={disabled}
				aria-label={nextLabel}
			>
				<ChevronRightIcon className="size-4" />
			</Button>
		</div>
	);
}

/**
 * One wrapping row of controls, used by both the log page and the sheet: the
 * row wraps to the width it is given, so a narrow sheet needs no second
 * implementation. Reading settings that are set once and left alone
 * (timestamps, wrapping, tail length, export) live in the overflow menu; only
 * the controls a reader reaches for mid-session stay on the surface.
 */
export function LogToolbar({
	viewState,
	searchParsed,
	freeText,
	searchInputRef,
	excludeMatches,
	setExcludeMatches,
	autoScroll,
	setAutoScroll,
	availableLogLevels,
	searchMatches,
	currentMatchIndex,
	onPreviousMatch,
	onNextMatch,
	sortedPinnedIndices,
	currentPinnedIndex,
	onNavigatePins,
	isStreaming,
	isStreamPaused,
	isReconnecting,
	isLoadingLogs,
	bufferedCount,
	onToggleStreaming,
	onTogglePause,
	onRefresh,
	onLogLinesChange,
	fontSize,
	onStepFontSize,
	onDownload,
	onShowShortcutHelp,
	totalCount,
	filteredCount,
	isHistory,
	showSourceToggle,
	title,
	canFullscreen,
}: LogToolbarProps) {
	const {
		source,
		setSource,
		searchText,
		setSearchText,
		useRegex,
		setUseRegex,
		selectedLevels,
		setSelectedLevels,
		showTimestamps,
		setShowTimestamps,
		wrapText,
		setWrapText,
		logLines,
		timeRange,
		setTimeRange,
		isFullscreen,
		setIsFullscreen,
	} = viewState;

	// History searches server-side: the non-matching lines were never sent, so
	// there is nothing to step through.
	const showMatchNav = !isHistory && Boolean(freeText) && !excludeMatches;

	return (
		<div className="flex flex-wrap items-center gap-2">
			{isFullscreen && title && (
				<h2 className="max-w-full truncate pr-1 text-base font-semibold sm:max-w-64 sm:text-sm">
					{title}
				</h2>
			)}

			{showSourceToggle && (
				<div className="flex shrink-0 items-center gap-0.5 rounded-md bg-muted p-0.5">
					{LOG_SOURCES.map((value) => (
						<Button
							key={value}
							variant="ghost"
							data-active={source === value}
							onClick={() => setSource(value)}
							aria-pressed={source === value}
							className={segmentButtonClass}
						>
							{value === "live" ? "Live" : "History"}
						</Button>
					))}
				</div>
			)}

			<div className="relative min-w-48 flex-1 sm:max-w-sm">
				<SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
				<Input
					ref={searchInputRef}
					type="search"
					name="log-search"
					aria-label="Search logs"
					placeholder={
						useRegex ? "Search by regex…" : "Search logs or key=value…"
					}
					value={searchText}
					onChange={(e) => setSearchText(e.target.value)}
					className={`pr-11 pl-8 ${
						useRegex && searchParsed.error
							? "border-destructive focus-visible:ring-destructive/30"
							: ""
					}`}
				/>
				<ActionButton appearance="ghost"
					type="button"
					onClick={() => setUseRegex(!useRegex)}
					aria-label={
						useRegex ? "Switch to plain text search" : "Switch to regex search"
					}
					aria-pressed={useRegex}
					className={`absolute top-1/2 right-1.5 -translate-y-1/2 rounded px-1.5 py-1 font-mono text-xs leading-none ${
						useRegex
							? "bg-primary text-primary-foreground"
							: "text-muted-foreground hover:bg-muted hover:text-foreground"
					}`}
				>
					.*
				</ActionButton>
			</div>

			{showMatchNav && (
				<StepNav
					label={
						searchMatches.length > 0
							? `${currentMatchIndex + 1} of ${searchMatches.length}`
							: "No matches"
					}
					disabled={searchMatches.length === 0}
					onPrevious={onPreviousMatch}
					onNext={onNextMatch}
					previousLabel="Previous match"
					nextLabel="Next match"
				/>
			)}

			{sortedPinnedIndices.length > 0 && (
				<StepNav
					label={`${Math.min(currentPinnedIndex + 1, sortedPinnedIndices.length)} of ${sortedPinnedIndices.length} pinned`}
					disabled={false}
					onPrevious={() => onNavigatePins(-1)}
					onNext={() => onNavigatePins(1)}
					previousLabel="Previous pinned line"
					nextLabel="Next pinned line"
				/>
			)}

			<div className="ml-auto flex flex-wrap items-center gap-2">
				{isReconnecting && (
					<span className="animate-pulse text-sm text-muted-foreground">
						Reconnecting…
					</span>
				)}

				{filteredCount !== totalCount && (
					<span className="text-sm whitespace-nowrap text-muted-foreground tabular-nums">
						{filteredCount} of {totalCount}
					</span>
				)}

				<LevelFilterPopover
					selectedLevels={selectedLevels}
					setSelectedLevels={setSelectedLevels}
					availableLogLevels={availableLogLevels}
					className={activeControlClass}
				/>

				<TimeRangeControl
					timeRange={timeRange}
					setTimeRange={setTimeRange}
					disabled={isStreaming}
					className={activeControlClass}
				/>

				{!isHistory && (
					<>
						<Button
							variant="outline"
							data-active={isStreaming}
							onClick={onToggleStreaming}
							disabled={isLoadingLogs && !isStreaming}
							aria-pressed={isStreaming}
							className={activeControlClass}
						>
							{isStreaming ? (
								<SquareIcon className="size-4" />
							) : (
								<PlayIcon className="size-4" />
							)}
							{isStreaming ? "Stop" : "Stream"}
						</Button>

						{isStreaming && (
							<Button
								variant="outline"
								data-active={isStreamPaused}
								onClick={onTogglePause}
								aria-pressed={isStreamPaused}
								className={activeControlClass}
							>
								{isStreamPaused ? (
									<PlayIcon className="size-4" />
								) : (
									<PauseIcon className="size-4" />
								)}
								{isStreamPaused ? "Resume" : "Pause"}
								{isStreamPaused && bufferedCount > 0 && (
									<span className="text-muted-foreground tabular-nums">
										{bufferedCount}
									</span>
								)}
							</Button>
						)}

						<Tooltip>
							<TooltipTrigger asChild>
								<Button
									variant="outline"
									size="icon-sm"
									data-active={autoScroll}
									onClick={() => setAutoScroll(!autoScroll)}
									aria-label={`Auto-scroll ${autoScroll ? "on" : "off"}`}
									aria-pressed={autoScroll}
									className={`${activeControlClass} ${activeControlClass}`}
								>
									{autoScroll ? (
										<ArrowDownToLineIcon className="size-4" />
									) : (
										<ArrowDownIcon className="size-4" />
									)}
								</Button>
							</TooltipTrigger>
							<TooltipContent>
								Auto-scroll {autoScroll ? "on" : "off"}
							</TooltipContent>
						</Tooltip>
					</>
				)}

				<Tooltip>
					<TooltipTrigger asChild>
						<Button
							variant="outline"
							size="icon-sm"
							onClick={onRefresh}
							disabled={isStreaming || isLoadingLogs}
							aria-label="Refresh logs"
							className={activeControlClass}
						>
							<RefreshCcwIcon
								className={`size-4 ${isLoadingLogs ? "animate-spin" : ""}`}
							/>
						</Button>
					</TooltipTrigger>
					<TooltipContent>Refresh logs</TooltipContent>
				</Tooltip>

				<DropdownMenu>
					<DropdownMenuTrigger asChild>
						<Button
							variant="outline"
							size="icon-sm"
							aria-label="Log view options"
							className={activeControlClass}
						>
							<EllipsisVerticalIcon className="size-4" />
						</Button>
					</DropdownMenuTrigger>
					<DropdownMenuContent align="end" className="w-56">
						<DropdownMenuLabel>View</DropdownMenuLabel>
						<DropdownMenuItem
							onClick={() => setShowTimestamps(!showTimestamps)}
						>
							<span className="flex-1">Timestamps</span>
							{showTimestamps && <CheckIcon className="size-4" />}
						</DropdownMenuItem>
						<DropdownMenuItem onClick={() => setWrapText(!wrapText)}>
							<span className="flex-1">Wrap long lines</span>
							{wrapText && <CheckIcon className="size-4" />}
						</DropdownMenuItem>
						<DropdownMenuItem
							closeOnClick={false}
							className="justify-between gap-3"
						>
							<span>Text size</span>
							<div className="flex items-center gap-0.5">
								<Button
									variant="ghost"
									size="icon-sm"
									onClick={() => onStepFontSize(-1)}
									disabled={fontSize === LOG_FONT_SIZES[0]}
									aria-label="Decrease text size"
									className="size-7"
								>
									<MinusIcon className="size-4" />
								</Button>
								<span className="w-6 text-center tabular-nums">{fontSize}</span>
								<Button
									variant="ghost"
									size="icon-sm"
									onClick={() => onStepFontSize(1)}
									disabled={fontSize === LOG_FONT_SIZES.at(-1)}
									aria-label="Increase text size"
									className="size-7"
								>
									<PlusIcon className="size-4" />
								</Button>
							</div>
						</DropdownMenuItem>
						{!isHistory && freeText && (
							<DropdownMenuItem
								onClick={() => setExcludeMatches(!excludeMatches)}
							>
								<span className="flex-1">Hide matching lines</span>
								{excludeMatches && <CheckIcon className="size-4" />}
							</DropdownMenuItem>
						)}
						{!isHistory && (
							<DropdownMenuItem
								closeOnClick={false}
								className="justify-between gap-3"
							>
								<span>Tail</span>
								<Input
									name="log-lines"
									type="text"
									inputMode="numeric"
									pattern="[0-9]*"
									aria-label="Number of log lines to load"
									value={logLines}
									onChange={(e) => onLogLinesChange(e.target.value)}
									disabled={isStreaming}
									className="h-7 w-20 text-center tabular-nums"
								/>
							</DropdownMenuItem>
						)}
						<DropdownMenuSeparator />
						<DropdownMenuItem onClick={() => onDownload("json")}>
							<DownloadIcon className="size-4" />
							Download as JSON
						</DropdownMenuItem>
						<DropdownMenuItem onClick={() => onDownload("txt")}>
							<DownloadIcon className="size-4" />
							Download as TXT
						</DropdownMenuItem>
						<DropdownMenuSeparator />
						<DropdownMenuItem onClick={onShowShortcutHelp}>
							<HelpCircleIcon className="size-4" />
							Keyboard shortcuts
						</DropdownMenuItem>
					</DropdownMenuContent>
				</DropdownMenu>

				{canFullscreen && (
					<Tooltip>
						<TooltipTrigger asChild>
							<Button
								variant="outline"
								size="icon-sm"
								data-active={isFullscreen}
								onClick={() => setIsFullscreen(!isFullscreen)}
								aria-label={isFullscreen ? "Exit fullscreen" : "Fullscreen"}
								aria-pressed={isFullscreen}
								className={activeControlClass}
							>
								{isFullscreen ? (
									<MinimizeIcon className="size-4" />
								) : (
									<MaximizeIcon className="size-4" />
								)}
							</Button>
						</TooltipTrigger>
						<TooltipContent>
							{isFullscreen ? "Exit fullscreen" : "Fullscreen"}
						</TooltipContent>
					</Tooltip>
				)}
			</div>
		</div>
	);
}
