import { TextArea } from "@/design-system/components/TextArea";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { toast } from "@/lib/notifications";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
	deployCoolifyEnv,
	saveCoolifyEnv,
	type CoolifyEnvChange,
} from "../api/coolify-env";
import type { ContainerEnvResponse } from "../api/get-container-env-variables";
import { isSecretKey } from "./env-file";
import { PanelNote } from "./container-panel-ui";
import { EnvConfirmDialog } from "./env-confirm-dialog";
import {
	compareWithRunning,
	describeEnvChanges,
	RunningEnvSummary,
} from "./running-env";

// Coolify injects these at deploy time; the server refuses to save them.
const isCoolifyGenerated = (key: string) =>
	key.startsWith("COOLIFY_") || key === "SOURCE_COMMIT";

export function CoolifyEnvPanel({
	containerId,
	containerHost,
	configuration,
	runningEnv,
	isReadOnly,
}: {
	containerId: string;
	containerHost: string;
	configuration: ContainerEnvResponse;
	runningEnv?: string[];
	isReadOnly: boolean;
}) {
	const queryClient = useQueryClient();
	const [changes, setChanges] = useState<Record<string, CoolifyEnvChange>>({});
	const [newKey, setNewKey] = useState("");
	const [newValue, setNewValue] = useState("");
	const [saved, setSaved] = useState(false);
	const [revealed, setRevealed] = useState<ReadonlySet<string>>(new Set());
	const [needsReload, setNeedsReload] = useState(false);
	const [confirming, setConfirming] = useState<"save" | "deploy" | null>(null);
	const variables = configuration.variables ?? [];
	const isApplication = configuration.resource_type === "application";
	// The running container is production. Build-only variables never reach
	// it, and shared references resolve to values VPS Monitor does not read.
	// Memoized: every keystroke in a value re-renders the panel.
	const comparison = useMemo(
		() =>
			isApplication && runningEnv
				? compareWithRunning(
						Object.fromEntries(
							(configuration.variables ?? [])
								.filter((v) => !v.is_preview && v.is_runtime !== false)
								.map((v) => [
									v.key,
									v.is_shared || v.value?.includes("{{") ? null : v.value,
								]),
						),
						runningEnv,
					)
				: undefined,
		[isApplication, runningEnv, configuration.variables],
	);
	const pendingDeploy = (comparison?.pending.length ?? 0) > 0;
	const scoped = (change: CoolifyEnvChange) =>
		change.is_preview ? `${change.key} (preview)` : change.key;
	const pendingChanges = Object.values(changes);
	const saveSummary = describeEnvChanges({
		added: pendingChanges.filter((c) => !c.uuid).map(scoped),
		changed: pendingChanges.filter((c) => c.uuid && !c.remove).map(scoped),
		removed: pendingChanges.filter((c) => c.remove).map(scoped),
	});
	const refresh = () =>
		queryClient.invalidateQueries({
			queryKey: ["container-env", containerId, containerHost],
		});
	const save = useMutation({
		mutationFn: () =>
			saveCoolifyEnv(containerId, containerHost, Object.values(changes)),
		onSuccess: async () => {
			setChanges({});
			setSaved(
				(previous) =>
					previous ||
					Object.values(changes).some((change) => !change.is_preview),
			);
			await refresh();
			toast.success("Environment saved in Coolify", {
				description: Object.values(changes).some((change) => !change.is_preview)
					? "Deploy through Coolify to apply production changes."
					: "Deploy the preview in Coolify to apply preview changes.",
			});
		},
		onError: async (error: Error) => {
			setSaved(false);
			setNeedsReload(true);
			await refresh();
			toast.error("Coolify save failed", { description: error.message });
		},
	});
	const deploy = useMutation({
		mutationFn: () => deployCoolifyEnv(containerId, containerHost),
		onSuccess: () => {
			setSaved(false);
			toast.success("Coolify deployment requested", {
				description:
					"Check Coolify for deployment progress. The container ID may change.",
			});
			queryClient.invalidateQueries({ queryKey: ["containers"] });
		},
		onError: (error: Error) =>
			toast.error("Deployment request failed", { description: error.message }),
	});
	const reload = useMutation({
		mutationFn: () =>
			queryClient.refetchQueries(
				{ queryKey: ["container-env", containerId, containerHost] },
				{ throwOnError: true },
			),
		onSuccess: () => {
			setChanges({});
			setNeedsReload(false);
		},
		onError: (error: Error) =>
			toast.error("Could not refresh Coolify configuration", {
				description: error.message,
			}),
	});
	const busy = save.isPending || deploy.isPending || reload.isPending;
	const locked = isReadOnly || busy || needsReload;
	const update = (identity: string, change: CoolifyEnvChange | undefined) => {
		setChanges((previous) => {
			const next = { ...previous };
			if (change) next[identity] = change;
			else delete next[identity];
			return next;
		});
	};
	return (
		<div className="space-y-4">
			<PanelNote>
				Editing Coolify's saved configuration. Saving keeps variable settings
				and does not restart the container. Service changes apply to the whole
				service. Hidden values stay unknown until explicitly replaced.
			</PanelNote>
			{comparison && (
				<RunningEnvSummary
					comparison={comparison}
					platform="Coolify"
					isGenerated={isCoolifyGenerated}
				/>
			)}
			{variables.map((variable) => {
				const change = changes[variable.uuid];
				const removed = change?.remove;
				const masked =
					isSecretKey(variable.key) &&
					variable.value != null &&
					!revealed.has(variable.uuid);
				const settings = [
					variable.is_preview ? "Preview" : "Production",
					variable.is_buildtime && "Build",
					variable.is_runtime && "Runtime",
					variable.is_shared && "Shared reference",
					variable.is_literal && "Literal",
					variable.is_multiline && "Multiline",
					variable.is_shown_once && "Hidden in Coolify",
				]
					.filter(Boolean)
					.join(" · ");
				return (
					<div
						key={variable.uuid}
						role="group"
						aria-label={`${variable.key} ${variable.is_preview ? "preview" : "production"}`}
						className="space-y-2 border-b border-border pb-3"
					>
						<div className="flex items-center justify-between gap-2">
							<div className="min-w-0">
								<p className="break-all font-mono">{variable.key}</p>
								<p className="text-sm text-muted-foreground">{settings}</p>
							</div>
							{isSecretKey(variable.key) && variable.value != null && (
								<Button
									variant="ghost"
									onClick={() =>
										setRevealed((previous) => {
											const next = new Set(previous);
											if (next.has(variable.uuid)) next.delete(variable.uuid);
											else next.add(variable.uuid);
											return next;
										})
									}
								>
									{revealed.has(variable.uuid) ? "Hide value" : "Reveal value"}
								</Button>
							)}
							{!isReadOnly && (
								<Button
									variant="ghost"
									disabled={locked}
									onClick={() =>
										update(
											variable.uuid,
											removed
												? undefined
												: {
														uuid: variable.uuid,
														expected_value: change
															? change.expected_value
															: (variable.value ?? null),
														key: variable.key,
														is_preview: variable.is_preview,
														remove: true,
													},
										)
									}
								>
									{removed ? "Undo removal" : "Remove"}
								</Button>
							)}
						</div>
						{removed ? (
							<p className="text-sm text-muted-foreground">
								Will be removed when saved.
							</p>
						) : (
							<TextArea
								aria-label={`${variable.key} ${variable.is_preview ? "preview" : "production"} value`}
								className="w-full [&_textarea]:font-mono"
								rows={variable.is_multiline ? 4 : 1}
								readOnly={locked || masked}
								placeholder={
									variable.value == null
										? "Unknown value. Enter a replacement to change it."
										: undefined
								}
								value={
									masked ? "••••••••" : (change?.value ?? variable.value ?? "")
								}
								onValueChange={(nextValue) =>
									update(
										variable.uuid,
										nextValue === (variable.value ?? "")
											? undefined
											: {
													uuid: variable.uuid,
													expected_value: change
														? change.expected_value
														: (variable.value ?? null),
													key: variable.key,
													is_preview: variable.is_preview,
													value: nextValue,
												},
									)
								}
							/>
						)}
					</div>
				);
			})}
			{Object.entries(changes)
				.filter(([, change]) => !change.uuid)
				.map(([identity, change]) => (
					<div key={identity} className="flex items-center gap-2">
						<span className="font-mono">{change.key}</span>
						<span className="text-sm text-muted-foreground">
							New production variable
						</span>
						<TextArea
							aria-label={`${change.key} new value`}
							className="w-full [&_textarea]:font-mono"
							value={change.value ?? ""}
							disabled={locked}
							onValueChange={(nextValue) =>
								update(identity, { ...change, value: nextValue })
							}
						/>
						<Button
							variant="ghost"
							disabled={locked}
							onClick={() => update(identity, undefined)}
						>
							Remove
						</Button>
					</div>
				))}
			{!isReadOnly && (
				<>
					<div className="flex flex-wrap gap-2">
						<Input
							aria-label="New Coolify variable name"
							placeholder="NAME"
							value={newKey}
							disabled={locked}
							onChange={(event) => setNewKey(event.target.value)}
						/>
						<TextArea
							aria-label="New Coolify variable value"
							placeholder="Value"
							className="w-full [&_textarea]:font-mono"
							value={newValue}
							disabled={locked}
							onValueChange={(nextValue) => setNewValue(nextValue)}
						/>
						<Button
							disabled={locked || !newKey.trim()}
							onClick={() => {
								const key = newKey.trim();
								if (
									variables.some(
										(variable) => variable.key === key && !variable.is_preview,
									) ||
									Object.values(changes).some(
										(change) => change.key === key && !change.is_preview,
									)
								) {
									toast.error(`${key} already exists`);
									return;
								}
								update(`new:${key}`, {
									key,
									value: newValue,
									is_preview: false,
								});
								setNewKey("");
								setNewValue("");
							}}
						>
							Add variable
						</Button>
					</div>
					<PanelNote>
						Coolify may also create a preview copy of new application variables.
						Shared references use their saved reference text. Preview changes
						apply when you deploy the preview in Coolify.
					</PanelNote>
					{needsReload && (
						<p role="alert" className="text-sm text-destructive">
							{save.error?.message} Review the refreshed configuration before
							retrying.{" "}
							<Button
								variant="ghost"
								disabled={busy}
								onClick={() => reload.mutate()}
							>
								Discard draft and review saved values
							</Button>
						</p>
					)}
					<div className="flex flex-wrap gap-2">
						<Button
							disabled={locked || Object.keys(changes).length === 0}
							onClick={() => setConfirming("save")}
						>
							{save.isPending ? "Saving…" : "Save in Coolify"}
						</Button>
						<Button
							variant="ghost"
							disabled={locked || Object.keys(changes).length === 0}
							onClick={() => {
								setChanges({});
								setNeedsReload(false);
							}}
						>
							Discard
						</Button>
						{(saved || pendingDeploy) && (
							<Button
								disabled={
									busy || needsReload || Object.keys(changes).length > 0
								}
								onClick={() => setConfirming("deploy")}
							>
								{deploy.isPending
									? "Requesting deployment…"
									: isApplication
										? "Deploy production through Coolify"
										: "Restart service through Coolify"}
							</Button>
						)}
					</div>
				</>
			)}
			<EnvConfirmDialog
				copy={
					confirming === "save"
						? {
								title: "Save in Coolify?",
								description: `${saveSummary} ${isApplication ? "This changes the application's saved configuration." : "Service variables apply to every container in the service."} Shared variables themselves are not changed. Nothing restarts until you deploy.`,
								confirmLabel: "Save",
							}
						: confirming === "deploy"
							? {
									title: isApplication
										? "Deploy through Coolify?"
										: "Restart service through Coolify?",
									description: isApplication
										? "Coolify runs a full deployment with the saved configuration, including the build, so build variables apply too. It can restart the application and cause downtime."
										: "This restarts the whole service with the saved configuration and can cause downtime.",
									confirmLabel: isApplication ? "Deploy" : "Restart",
								}
							: null
				}
				onOpenChange={(open) => {
					if (!open) setConfirming(null);
				}}
				onConfirm={() =>
					confirming === "save" ? save.mutate() : deploy.mutate()
				}
			/>
		</div>
	);
}
