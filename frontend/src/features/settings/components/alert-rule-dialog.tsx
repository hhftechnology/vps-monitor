import { Button as ActionButton } from "@/design-system/components/Button";
import { type ReactNode, useState } from "react";
import { toast } from "@/lib/notifications";
import { Button } from "@/components/ui/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import {
	AlertTriangleIcon,
	ArrowLeftIcon,
	CheckIcon,
	GaugeIcon,
	HeartPulseIcon,
	type IconComponent,
	MemoryStickIcon,
	OctagonXIcon,
	RefreshCwIcon,
	RegexIcon,
	RotateCcwIcon,
	SlidersHorizontalIcon,
	TrendingUpIcon,
	XIcon,
} from "@/components/ui/icons";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
	Select,
	SelectItem,
	} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";

import type { AlertRulePayload } from "../api/create-alert-rule";
import type {
	AlertEventKind,
	AlertResourceMetric,
	AlertRule,
	AlertRuleType,
} from "../api/get-alert-rules";
import { useCreateAlertRule, useUpdateAlertRule } from "../hooks/use-alerts";
import { useTargetOptions } from "../hooks/use-target-options";
import { MultiCombobox } from "./multi-combobox";

const LOG_LEVELS = [
	"TRACE",
	"DEBUG",
	"INFO",
	"WARN",
	"ERROR",
	"FATAL",
	"PANIC",
];

interface FormState {
	name: string;
	type: AlertRuleType;
	/** Collection and resource rules: how long the condition lasts first. */
	delayMinutes: string;
	minLevel: string;
	pattern: string;
	die: boolean;
	oom: boolean;
	unhealthy: boolean;
	restart: boolean;
	metric: AlertResourceMetric;
	aboveValue: string;
	aboveUnit: "percent" | "MiB" | "GiB";
	rateEnabled: boolean;
	threshold: string;
	windowSeconds: string;
	containers: string[];
	projects: string[];
	hosts: string[];
	cooldownValue: string;
	cooldownUnit: "minutes" | "seconds";
}

const EMPTY_FORM: FormState = {
	name: "",
	type: "log",
	delayMinutes: "2",
	minLevel: "any",
	pattern: "",
	die: false,
	oom: false,
	unhealthy: false,
	restart: false,
	metric: "memory",
	aboveValue: "90",
	aboveUnit: "percent",
	rateEnabled: false,
	threshold: "1",
	windowSeconds: "",
	containers: [],
	projects: [],
	hosts: [],
	cooldownValue: "",
	cooldownUnit: "minutes",
};

interface Preset {
	id: string;
	icon: IconComponent;
	title: string;
	description: string;
	form: Partial<FormState>;
	focus: "pattern" | "name" | null;
}

const PRESETS: Preset[] = [
	{
		id: "crashed",
		icon: OctagonXIcon,
		title: "Container crashed",
		description: "Alert whenever a container dies.",
		form: { name: "Container crashed", type: "event", die: true },
		focus: null,
	},
	{
		id: "crash-loop",
		icon: RotateCcwIcon,
		title: "Crash looping",
		description: "A container dies 3 times within 2 minutes.",
		form: {
			name: "Crash looping",
			type: "event",
			die: true,
			rateEnabled: true,
			threshold: "3",
			windowSeconds: "120",
		},
		focus: null,
	},
	{
		id: "restart-loop",
		icon: RefreshCwIcon,
		title: "Restart loop",
		description: "A container restarts 3 times within 10 minutes.",
		form: {
			name: "Restart loop",
			type: "event",
			restart: true,
			rateEnabled: true,
			threshold: "3",
			windowSeconds: "600",
		},
		focus: null,
	},
	{
		id: "oom",
		icon: MemoryStickIcon,
		title: "Out of memory",
		description: "A container is killed for exceeding its memory limit.",
		form: { name: "Out of memory", type: "event", oom: true },
		focus: null,
	},
	{
		id: "unhealthy",
		icon: HeartPulseIcon,
		title: "Health check failing",
		description: "A container's health check transitions to unhealthy.",
		form: { name: "Health check failing", type: "event", unhealthy: true },
		focus: null,
	},
	{
		id: "high-memory",
		icon: GaugeIcon,
		title: "High memory",
		description:
			"A container stays above 90% of its memory limit for 5 minutes.",
		form: { name: "High memory", type: "resource", delayMinutes: "5" },
		focus: null,
	},
	{
		id: "error-spike",
		icon: TrendingUpIcon,
		title: "Error spike",
		description: "5 lines at ERROR or above within a minute.",
		form: {
			name: "Error spike",
			type: "log",
			minLevel: "ERROR",
			rateEnabled: true,
			threshold: "5",
			windowSeconds: "60",
		},
		focus: null,
	},
	{
		id: "pattern",
		icon: RegexIcon,
		title: "Log pattern",
		description: "A log line matches a regular expression.",
		form: { name: "Log pattern", type: "log" },
		focus: "pattern",
	},
	{
		id: "collection",
		icon: AlertTriangleIcon,
		title: "Collection failing",
		description:
			"VPS Monitor can't reach a host, read a container's logs or store them.",
		form: { name: "Collection failing", type: "collection" },
		focus: null,
	},
	{
		id: "custom",
		icon: SlidersHorizontalIcon,
		title: "Custom",
		description: "Start from a blank rule.",
		form: {},
		focus: "name",
	},
];

function ruleToForm(rule: AlertRule): FormState {
	const cooldown = rule.cooldownSeconds ?? 0;
	const isSustained = rule.type === "collection" || rule.type === "resource";
	const bytes = rule.aboveBytes ?? 0;
	const gib = 1024 ** 3;
	return {
		name: rule.name,
		type: rule.type,
		delayMinutes: isSustained
			? String(Math.max(1, Math.round((rule.windowSeconds ?? 60) / 60)))
			: EMPTY_FORM.delayMinutes,
		restart: rule.events?.includes("restart") ?? false,
		metric: rule.metric ?? EMPTY_FORM.metric,
		aboveValue:
			bytes > 0
				? String(
						bytes % gib === 0 ? bytes / gib : Math.round(bytes / 1024 ** 2),
					)
				: rule.abovePercent
					? String(rule.abovePercent)
					: EMPTY_FORM.aboveValue,
		aboveUnit: bytes > 0 ? (bytes % gib === 0 ? "GiB" : "MiB") : "percent",
		minLevel: rule.minLevel ?? "any",
		pattern: rule.pattern ?? "",
		die: rule.events?.includes("die") ?? false,
		oom: rule.events?.includes("oom") ?? false,
		unhealthy: rule.events?.includes("unhealthy") ?? false,
		rateEnabled:
			!isSustained && (rule.threshold > 1 || Boolean(rule.windowSeconds)),
		threshold: String(rule.threshold),
		windowSeconds: rule.windowSeconds ? String(rule.windowSeconds) : "",
		containers: rule.containers ?? [],
		projects: rule.projects ?? [],
		hosts: rule.hosts ?? [],
		cooldownValue:
			cooldown > 0
				? String(cooldown % 60 === 0 ? cooldown / 60 : cooldown)
				: "",
		cooldownUnit: cooldown > 0 && cooldown % 60 !== 0 ? "seconds" : "minutes",
	};
}

function buildPayload(
	form: FormState,
): { error: string } | { payload: AlertRulePayload } {
	const name = form.name.trim();
	if (!name) return { error: "Rule name is required" };

	const payload: AlertRulePayload = {
		name,
		enabled: true,
		type: form.type,
		threshold: 1,
	};

	if (form.type === "collection" || form.type === "resource") {
		const minutes = Number.parseInt(form.delayMinutes, 10);
		if (Number.isNaN(minutes) || minutes < 1 || minutes > 60) {
			return { error: "The duration must be between 1 and 60 minutes" };
		}
		payload.windowSeconds = minutes * 60;
	}
	if (form.type === "resource") {
		const value = Number.parseFloat(form.aboveValue);
		if (Number.isNaN(value) || value <= 0) {
			return { error: "The limit must be greater than 0" };
		}
		payload.metric = form.metric;
		if (form.metric === "memory" && form.aboveUnit !== "percent") {
			payload.aboveBytes = Math.round(
				value * 1024 ** (form.aboveUnit === "GiB" ? 3 : 2),
			);
		} else if (form.metric === "memory" && value > 100) {
			return { error: "A memory percentage can't be above 100" };
		} else {
			payload.abovePercent = value;
		}
	} else if (form.type === "log") {
		const pattern = form.pattern.trim();
		if (form.minLevel === "any" && !pattern) {
			return { error: "Log rules need a minimum level or a pattern" };
		}
		if (form.minLevel !== "any") payload.minLevel = form.minLevel;
		if (pattern) payload.pattern = pattern;
	} else if (form.type === "event") {
		const events: AlertEventKind[] = [];
		if (form.die) events.push("die");
		if (form.oom) events.push("oom");
		if (form.unhealthy) events.push("unhealthy");
		if (form.restart) events.push("restart");
		if (events.length === 0) {
			return { error: "Event rules need at least one event" };
		}
		payload.events = events;
	}

	if (
		form.rateEnabled &&
		form.type !== "collection" &&
		form.type !== "resource"
	) {
		const threshold = Number.parseInt(form.threshold, 10);
		if (!Number.isNaN(threshold) && threshold > 0) {
			payload.threshold = threshold;
		}
		const windowSeconds = Number.parseInt(form.windowSeconds, 10);
		if (!Number.isNaN(windowSeconds) && windowSeconds > 0) {
			payload.windowSeconds = windowSeconds;
		}
	}

	const cooldown = Number.parseInt(form.cooldownValue, 10);
	if (!Number.isNaN(cooldown) && cooldown > 0) {
		payload.cooldownSeconds =
			form.cooldownUnit === "minutes" ? cooldown * 60 : cooldown;
	}

	// A collection failure belongs to a host, so collection rules target hosts
	// only.
	if (form.type !== "collection") {
		if (form.containers.length > 0) payload.containers = form.containers;
		if (form.projects.length > 0) payload.projects = form.projects;
	}
	if (form.hosts.length > 0) payload.hosts = form.hosts;

	return { payload };
}

function formatList(values: string[]): string {
	if (values.length <= 2) return values.join(" and ");
	return `${values[0]}, ${values[1]} and ${values.length - 2} more`;
}

function quietPeriod(form: FormState): string {
	if (!form.cooldownValue) return "5 minutes";
	const unit =
		form.cooldownValue === "1"
			? form.cooldownUnit.slice(0, -1)
			: form.cooldownUnit;
	return `${form.cooldownValue} ${unit}`;
}

function resourceLimit(form: FormState): string {
	const metric = form.metric === "cpu" ? "CPU" : "memory";
	if (form.metric === "memory" && form.aboveUnit !== "percent") {
		return `${metric} above ${form.aboveValue || "?"} ${form.aboveUnit}`;
	}
	return `${metric} above ${form.aboveValue || "?"}%`;
}

function summarize(form: FormState): string {
	if (form.type === "collection") {
		const hosts = form.hosts.length > 0 ? formatList(form.hosts) : "any host";
		const minutes = form.delayMinutes || "?";
		return `When VPS Monitor can't collect from ${hosts} or store logs for ${minutes} ${
			minutes === "1" ? "minute" : "minutes"
		} → alert once per host and again when it recovers. A new failure within ${quietPeriod(form)} of the last alert waits until then.`;
	}

	const targets: string[] = [];
	if (form.containers.length > 0) targets.push(formatList(form.containers));
	if (form.projects.length > 0) {
		targets.push(
			`${form.projects.length === 1 ? "project" : "projects"} ${formatList(form.projects)}`,
		);
	}
	if (form.hosts.length > 0) targets.push(`on ${formatList(form.hosts)}`);
	const target = targets.length > 0 ? targets.join(", ") : "any container";

	if (form.type === "resource") {
		const minutes = form.delayMinutes || "?";
		return `When ${target} stays at ${resourceLimit(form)} for ${minutes} ${
			minutes === "1" ? "minute" : "minutes"
		} → alert, and again when it settles. A new alert for the same container within ${quietPeriod(form)} of the last waits until then.`;
	}

	let condition: string;
	if (form.type === "log") {
		const qualifiers = [
			form.minLevel !== "any" ? `at ${form.minLevel} or above` : "",
			form.pattern.trim() ? `matching /${form.pattern.trim()}/` : "",
		]
			.filter(Boolean)
			.join(" ");
		if (form.rateEnabled) {
			condition = `logs ${form.threshold || "?"} lines${
				qualifiers ? ` ${qualifiers}` : ""
			} within ${form.windowSeconds || "?"}s`;
		} else {
			condition = `logs a line${qualifiers ? ` ${qualifiers}` : ""}`;
		}
	} else {
		const events =
			[
				form.die ? "dies" : "",
				form.oom ? "runs out of memory" : "",
				form.unhealthy ? "becomes unhealthy" : "",
				form.restart ? "restarts" : "",
			]
				.filter(Boolean)
				.join(" or ") || "…";
		condition = form.rateEnabled
			? `${events} ${form.threshold || "?"} times within ${form.windowSeconds || "?"}s`
			: events;
	}

	return `When ${target} ${condition} → alert, then stay quiet for ${quietPeriod(form)}.`;
}

// Extends the click target above/below the visual bounds so 32-36px controls
// meet a 40px minimum hit area.
const HIT_AREA = "relative after:absolute after:inset-x-0 after:-inset-y-1";

function SectionLabel({ children }: { children: ReactNode }) {
	return (
		<h4 className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
			{children}
		</h4>
	);
}

export function ToggleChip({
	label,
	pressed,
	onToggle,
}: {
	label: string;
	pressed: boolean;
	onToggle: () => void;
}) {
	return (
		<ActionButton appearance="ghost"
			type="button"
			aria-pressed={pressed}
			onClick={onToggle}
			className={cn(
				"inline-flex h-8 items-center gap-1.5 rounded-md border px-3 text-xs font-medium transition-colors",
				HIT_AREA,
				pressed
					? "border-primary/50 bg-primary/10 text-primary"
					: "border-input text-muted-foreground hover:bg-accent hover:text-accent-foreground",
			)}
		>
			{pressed && <CheckIcon className="size-3" />}
			{label}
		</ActionButton>
	);
}

function InlineNumberInput({
	id,
	value,
	onChange,
	min,
	max,
	placeholder,
	ariaLabel,
}: {
	id: string;
	value: string;
	onChange: (value: string) => void;
	min: number;
	max: number;
	placeholder?: string;
	ariaLabel: string;
}) {
	return (
		<Input
			id={id}
			type="number"
			min={min}
			max={max}
			value={value}
			onChange={(e) => onChange(e.target.value)}
			placeholder={placeholder}
			aria-label={ariaLabel}
			className="h-8 w-16 text-center tabular-nums"
		/>
	);
}

function PresetGrid({ onPick }: { onPick: (preset: Preset) => void }) {
	return (
		<div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
			{PRESETS.map((preset) => (
				<ActionButton appearance="ghost"
					key={preset.id}
					type="button"
					onClick={() => onPick(preset)}
					aria-label={`${preset.title} ${preset.description}`}
					className="flex items-start gap-3 rounded-xl border p-3 text-left transition-colors hover:border-primary/40 hover:bg-accent/50"
				>
					<span className="flex size-9 shrink-0 items-center justify-center rounded-xs border bg-muted/50">
						<preset.icon className="size-4 text-muted-foreground" />
					</span>
					<span className="min-w-0 space-y-0.5">
						<span className="block text-sm font-medium">{preset.title}</span>
						<span className="block text-xs text-muted-foreground">
							{preset.description}
						</span>
					</span>
				</ActionButton>
			))}
		</div>
	);
}

interface AlertRuleDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	rule: AlertRule | null;
}

export function AlertRuleDialog({
	open,
	onOpenChange,
	rule,
}: AlertRuleDialogProps) {
	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent
				className="max-h-[85vh] overflow-y-auto sm:max-w-xl"
				onEscapeKeyDown={(e) => {
					// Escape while a target combobox list is open should close the
					// list (handled by the combobox itself), not dismiss the dialog.
					if (
						e.target instanceof Element &&
						e.target.closest("[data-combobox-open]")
					) {
						e.preventDefault();
					}
				}}
			>
				{open && <RuleEditor rule={rule} onClose={() => onOpenChange(false)} />}
			</DialogContent>
		</Dialog>
	);
}

function RuleEditor({
	rule,
	onClose,
}: {
	rule: AlertRule | null;
	onClose: () => void;
}) {
	const isEdit = rule !== null;
	const [screen, setScreen] = useState<"presets" | "form">(
		isEdit ? "form" : "presets",
	);
	const [form, setForm] = useState<FormState>(() =>
		rule ? ruleToForm(rule) : EMPTY_FORM,
	);
	const [initialFocus, setInitialFocus] = useState<"pattern" | "name" | null>(
		null,
	);

	const createMutation = useCreateAlertRule();
	const updateMutation = useUpdateAlertRule();
	const isSaving = createMutation.isPending || updateMutation.isPending;

	const targetOptions = useTargetOptions();

	function set<K extends keyof FormState>(key: K, value: FormState[K]) {
		setForm((prev) => ({ ...prev, [key]: value }));
	}

	function applyPreset(preset: Preset) {
		setForm({ ...EMPTY_FORM, ...preset.form });
		setInitialFocus(preset.focus);
		setScreen("form");
	}

	// A crash loop is a die and a restart each round, so restart is picked on
	// its own: one rule counting both would reach its threshold twice as fast.
	function toggleEvent(kind: AlertEventKind) {
		setForm((prev) => {
			if (prev[kind]) return { ...prev, [kind]: false };
			if (kind === "restart") {
				return {
					...prev,
					die: false,
					oom: false,
					unhealthy: false,
					restart: true,
				};
			}
			return { ...prev, [kind]: true, restart: false };
		});
	}

	function enableRate() {
		setForm((prev) => ({
			...prev,
			rateEnabled: true,
			threshold: Number.parseInt(prev.threshold, 10) > 1 ? prev.threshold : "3",
			windowSeconds: prev.windowSeconds || "60",
		}));
	}

	function disableRate() {
		setForm((prev) => ({
			...prev,
			rateEnabled: false,
			threshold: "1",
			windowSeconds: "",
		}));
	}

	function handleSave() {
		const result = buildPayload(form);
		if ("error" in result) {
			toast.error(result.error);
			return;
		}
		if (rule) {
			updateMutation.mutate(
				{ id: rule.id, rule: { ...result.payload, enabled: rule.enabled } },
				{
					onSuccess: (updated) => {
						toast.success(`Rule "${updated.name}" updated`);
						onClose();
					},
					onError: (err) => toast.error(err.message),
				},
			);
		} else {
			createMutation.mutate(result.payload, {
				onSuccess: (created) => {
					toast.success(`Rule "${created.name}" created`);
					onClose();
				},
				onError: (err) => toast.error(err.message),
			});
		}
	}

	if (screen === "presets") {
		return (
			<div className="animate-in fade-in-0 slide-in-from-left-2 space-y-4 duration-200">
				<DialogHeader>
					<DialogTitle>New alert rule</DialogTitle>
					<DialogDescription>
						Start from a preset, or build a custom rule from scratch.
					</DialogDescription>
				</DialogHeader>
				<PresetGrid onPick={applyPreset} />
			</div>
		);
	}

	return (
		<div className="animate-in fade-in-0 slide-in-from-right-2 space-y-5 duration-200">
			<DialogHeader>
				<DialogTitle className="flex items-center gap-2">
					{!isEdit && (
						<ActionButton appearance="ghost"
							type="button"
							onClick={() => setScreen("presets")}
							aria-label="Back to presets"
							className={cn(
								"-ml-1 flex size-6 items-center justify-center rounded-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground",
								HIT_AREA,
							)}
						>
							<ArrowLeftIcon className="size-4" />
						</ActionButton>
					)}
					{isEdit ? "Edit alert rule" : "New alert rule"}
				</DialogTitle>
			</DialogHeader>

			<div className="space-y-3">
				<SectionLabel>When</SectionLabel>
				<div className="flex gap-1">
					<Button
						type="button"
						size="sm"
						variant={form.type === "log" ? "default" : "outline"}
						onClick={() => set("type", "log")}
					>
						Log
					</Button>
					<Button
						type="button"
						size="sm"
						variant={form.type === "event" ? "default" : "outline"}
						onClick={() => set("type", "event")}
					>
						Event
					</Button>
					<Button
						type="button"
						size="sm"
						variant={form.type === "resource" ? "default" : "outline"}
						onClick={() => set("type", "resource")}
					>
						Resource
					</Button>
					<Button
						type="button"
						size="sm"
						variant={form.type === "collection" ? "default" : "outline"}
						onClick={() => set("type", "collection")}
					>
						Collection
					</Button>
				</div>

				{form.type === "resource" ? (
					<div className="space-y-2">
						<div className="flex flex-wrap items-center gap-x-1.5 gap-y-2 text-sm">
							Alert when
							<Select
								value={form.metric}
								onValueChange={(v) =>
									setForm((prev) => ({
										...prev,
										metric: v === "cpu" ? "cpu" : "memory",
										aboveUnit: "percent",
									}))
								}
							 size="small" className="w-28" aria-label="Metric">
									<SelectItem value="cpu">CPU</SelectItem>
									<SelectItem value="memory">memory</SelectItem>
							</Select>
							stays above
							<Input
								id="alert-rule-above"
								type="number"
								min={0}
								value={form.aboveValue}
								onChange={(e) => set("aboveValue", e.target.value)}
								aria-label="Limit"
								className="h-8 w-16 text-center tabular-nums"
							/>
							{form.metric === "memory" ? (
								<Select
									value={form.aboveUnit}
									onValueChange={(v) =>
										set("aboveUnit", v === "MiB" || v === "GiB" ? v : "percent")
									}
								 size="small" className="w-20" aria-label="Unit">
										<SelectItem value="percent">%</SelectItem>
										<SelectItem value="MiB">MiB</SelectItem>
										<SelectItem value="GiB">GiB</SelectItem>
								</Select>
							) : (
								"%"
							)}
							for
							<InlineNumberInput
								id="alert-rule-duration"
								value={form.delayMinutes}
								onChange={(v) => set("delayMinutes", v)}
								min={1}
								max={60}
								placeholder="5"
								ariaLabel="Duration in minutes"
							/>
							minutes
						</div>
						<p className="text-xs text-muted-foreground">
							{form.metric === "cpu"
								? "CPU as the dashboard shows it: 100% is one full core."
								: "A percentage is of the container's memory limit, or of the host's memory when it has none."}{" "}
							Checked once a minute, only for running containers this rule
							targets.
						</p>
					</div>
				) : form.type === "collection" ? (
					<div className="space-y-2">
						<div className="flex flex-wrap items-center gap-x-1.5 gap-y-2 text-sm">
							Alert when VPS Monitor can't list a host, can't collect a container's
							logs, or can't store logs, for at least
							<InlineNumberInput
								id="alert-rule-delay"
								value={form.delayMinutes}
								onChange={(v) => set("delayMinutes", v)}
								min={1}
								max={60}
								placeholder="2"
								ariaLabel="Delay in minutes"
							/>
							minutes
						</div>
						<p className="text-xs text-muted-foreground">
							Checked once a minute. Containers whose logs the engine can't read
							and containers excluded from storage don't count. VPS Monitor can't
							alert while it is stopped itself; point an external monitor at
							/api/v1/healthz?strict=1 for that.
						</p>
					</div>
				) : form.type === "log" ? (
					<div className="space-y-3">
						<div className="flex items-start gap-3">
							<div className="space-y-1.5">
								<Label>Minimum level</Label>
								<Select
									value={form.minLevel}
									onValueChange={(v) => set("minLevel", v)}
								 size="small" className="w-32" aria-label="Minimum level">
										<SelectItem value="any">any</SelectItem>
										{LOG_LEVELS.map((level) => (
											<SelectItem key={level} value={level}>
												{level}
											</SelectItem>
										))}
								</Select>
							</div>
							<div className="min-w-0 flex-1 space-y-1.5">
								<Label htmlFor="alert-rule-pattern">
									Pattern{" "}
									<span className="font-normal text-muted-foreground">
										(optional)
									</span>
								</Label>
								<Input
									id="alert-rule-pattern"
									value={form.pattern}
									onChange={(e) => set("pattern", e.target.value)}
									placeholder="connection refused"
									className="h-8 font-mono"
									// oxlint-disable-next-line jsx-a11y/no-autofocus -- moves focus to the field the picked preset needs; the dialog is already open, so Radix won't
									autoFocus={initialFocus === "pattern"}
								/>
								<p className="text-xs text-muted-foreground">
									Regular expression, matched against the message.
								</p>
							</div>
						</div>
					</div>
				) : (
					<div className="flex flex-wrap items-center gap-2">
						<ToggleChip
							label="Container died"
							pressed={form.die}
							onToggle={() => toggleEvent("die")}
						/>
						<ToggleChip
							label="Out of memory"
							pressed={form.oom}
							onToggle={() => toggleEvent("oom")}
						/>
						<ToggleChip
							label="Unhealthy"
							pressed={form.unhealthy}
							onToggle={() => toggleEvent("unhealthy")}
						/>
						<ToggleChip
							label="Restarted"
							pressed={form.restart}
							onToggle={() => toggleEvent("restart")}
						/>
					</div>
				)}

				{form.type === "collection" ||
				form.type === "resource" ? null : form.rateEnabled ? (
					<div className="flex flex-wrap items-center gap-x-1.5 gap-y-2 text-sm">
						Alert after
						<InlineNumberInput
							id="alert-rule-threshold"
							value={form.threshold}
							onChange={(v) => set("threshold", v)}
							min={1}
							max={1000}
							ariaLabel="Occurrence threshold"
						/>
						occurrences within
						<InlineNumberInput
							id="alert-rule-window"
							value={form.windowSeconds}
							onChange={(v) => set("windowSeconds", v)}
							min={5}
							max={3600}
							placeholder="60"
							ariaLabel="Window in seconds"
						/>
						seconds
						<Button
							type="button"
							variant="ghost"
							size="icon"
							onClick={disableRate}
							aria-label="Remove rate condition"
							className="ml-0.5 size-6 text-muted-foreground hover:text-foreground"
						>
							<XIcon className="size-3.5" />
						</Button>
					</div>
				) : (
					<p className="text-sm">
						Alert on the first occurrence.{" "}
						<Button
							type="button"
							variant="link"
							size="sm"
							onClick={enableRate}
							className="h-auto p-0 text-xs"
						>
							Add a rate condition
						</Button>
					</p>
				)}
			</div>

			<div className="space-y-3">
				<div className="space-y-1.5">
					<SectionLabel>Where</SectionLabel>
					{form.type === "collection" ? (
						<p className="text-xs text-muted-foreground">
							{form.hosts.length === 0 ? "Applies to all hosts. " : ""}
							Log storage failures alert whatever the hosts.
						</p>
					) : (
						form.containers.length === 0 &&
						form.projects.length === 0 &&
						form.hosts.length === 0 && (
							<p className="text-xs text-muted-foreground">
								Applies to all containers. Narrow it down below.
							</p>
						)
					)}
				</div>
				{form.type !== "collection" && (
					<>
						<div className="space-y-1.5">
							<Label htmlFor="alert-rule-containers">Containers</Label>
							<MultiCombobox
								id="alert-rule-containers"
								placeholder="Add container..."
								options={targetOptions.containers}
								selected={form.containers}
								onChange={(values) => set("containers", values)}
							/>
						</div>
						<div className="space-y-1.5">
							<Label htmlFor="alert-rule-projects">Compose projects</Label>
							<MultiCombobox
								id="alert-rule-projects"
								placeholder="Add compose project..."
								options={targetOptions.projects}
								selected={form.projects}
								onChange={(values) => set("projects", values)}
							/>
						</div>
					</>
				)}
				<div className="space-y-1.5">
					<Label htmlFor="alert-rule-hosts">Hosts</Label>
					<MultiCombobox
						id="alert-rule-hosts"
						placeholder="Add host..."
						options={targetOptions.hosts}
						selected={form.hosts}
						onChange={(values) => set("hosts", values)}
					/>
				</div>
			</div>

			<div className="space-y-2">
				<SectionLabel>Then</SectionLabel>
				<div className="flex flex-wrap items-center gap-x-1.5 gap-y-2 text-sm">
					After alerting, stay quiet for
					<InlineNumberInput
						id="alert-rule-cooldown"
						value={form.cooldownValue}
						onChange={(v) => set("cooldownValue", v)}
						min={0}
						max={form.cooldownUnit === "minutes" ? 1440 : 86400}
						placeholder="5"
						ariaLabel={`Cooldown in ${form.cooldownUnit}`}
					/>
					{form.cooldownUnit}
					{form.cooldownValue === "" && (
						<span className="text-muted-foreground">(default)</span>
					)}
				</div>
				<p className="text-xs text-muted-foreground">
					{form.type === "collection"
						? "A recovery notice is sent as soon as collection works again."
						: form.type === "resource"
							? "A recovery notice is sent when use drops back under the limit or the container stops."
							: form.restart
								? "A recovery notice is sent once the container goes a full window without restarting."
								: "Repeat occurrences during the quiet period are counted and reported on the next alert."}
				</p>
			</div>

			<Separator />

			<div className="space-y-4">
				<p className="text-xs text-muted-foreground">{summarize(form)}</p>
				<div className="space-y-1.5">
					<Label htmlFor="alert-rule-name">Rule name</Label>
					<Input
						id="alert-rule-name"
						value={form.name}
						onChange={(e) => set("name", e.target.value)}
						placeholder="api errors"
						maxLength={64}
						className="h-8"
						// oxlint-disable-next-line jsx-a11y/no-autofocus -- moves focus to the field the picked preset needs; the dialog is already open, so Radix won't
						autoFocus={initialFocus === "name"}
					/>
				</div>
				<div className="flex justify-end gap-2">
					<Button type="button" variant="ghost" size="sm" onClick={onClose}>
						Cancel
					</Button>
					<Button
						type="button"
						size="sm"
						disabled={isSaving}
						onClick={handleSave}
					>
						{isSaving ? (
							<>
								<Spinner className="size-3" />
								Saving...
							</>
						) : isEdit ? (
							"Save changes"
						) : (
							"Create rule"
						)}
					</Button>
				</div>
			</div>
		</div>
	);
}
