import { useState } from "react";
import { toast } from "@/lib/notifications";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";

import {
	useTestCoolifyHost,
	useUpdateCoolifyHosts,
} from "../hooks/use-settings";
import type { CoolifyHostsConfig } from "../types";
import { showResultToast } from "./mutation-toast";
import { SaveButton } from "./save-button";
import {
	EnvBadge,
	Field,
	Note,
	Outcome,
	SettingsSection,
	SettingsTable,
	TBody,
	Td,
	Th,
	THead,
	Well,
} from "./settings-ui";
import { TruncatedValue } from "./truncated-value";

interface CoolifyHostsSectionProps {
	config: CoolifyHostsConfig;
}

interface EditingHost {
	hostName: string;
	apiURL: string;
	apiToken: string;
}

const EMPTY_HOST: EditingHost = { hostName: "", apiURL: "", apiToken: "" };

// Must match the server's secretMask constant. GET /settings returns tokens
// masked with this value, and the server only resolves it back to the stored
// token when the host name and API URL match an existing entry.
const SECRET_MASK = "••••••••";

export function CoolifyHostsSection({ config }: CoolifyHostsSectionProps) {
	const envHosts = config.hosts.filter((h) => h.source === "env");
	const originalFileHosts = config.hosts
		.filter((h) => h.source !== "env")
		.map(({ hostName, apiURL, apiToken }) => ({
			hostName,
			apiURL,
			apiToken,
		}));

	const [fileHosts, setFileHosts] = useState<EditingHost[]>(originalFileHosts);
	const [editingIndex, setEditingIndex] = useState<number | null>(null);
	const [editingHost, setEditingHost] = useState<EditingHost>(EMPTY_HOST);
	const [isAdding, setIsAdding] = useState(false);
	const [newHost, setNewHost] = useState<EditingHost>(EMPTY_HOST);
	const [testResults, setTestResults] = useState<
		Record<string, { success: boolean; message: string }>
	>({});
	const [testingKey, setTestingKey] = useState<string | null>(null);

	const updateMutation = useUpdateCoolifyHosts();
	const testMutation = useTestCoolifyHost();

	const hasChanges =
		fileHosts.length !== originalFileHosts.length ||
		fileHosts.some(
			(h, i) =>
				h.hostName !== originalFileHosts[i]?.hostName ||
				h.apiURL !== originalFileHosts[i]?.apiURL ||
				h.apiToken !== originalFileHosts[i]?.apiToken,
		);

	function handleSave() {
		updateMutation.mutate(
			{ hosts: fileHosts, revision: config.revision },
			showResultToast,
		);
	}

	function handleRemove(index: number) {
		setFileHosts((prev) => prev.filter((_, i) => i !== index));
		setTestResults({});
	}

	function handleStartEdit(index: number) {
		setEditingIndex(index);
		setEditingHost({ ...fileHosts[index] });
	}

	function handleCancelEdit() {
		setEditingIndex(null);
		setEditingHost(EMPTY_HOST);
	}

	function handleSaveEdit() {
		if (editingIndex === null) return;
		if (
			!editingHost.hostName.trim() ||
			!editingHost.apiURL.trim() ||
			!editingHost.apiToken.trim()
		) {
			toast.error("Host name, API URL, and API token are all required");
			return;
		}
		const trimmedName = editingHost.hostName.trim();
		if (envHosts.some((h) => h.hostName === trimmedName)) {
			toast.error(
				`Host name "${trimmedName}" is defined via environment variable`,
			);
			return;
		}
		if (
			fileHosts.some((h, i) => i !== editingIndex && h.hostName === trimmedName)
		) {
			toast.error(`Host name "${trimmedName}" already exists`);
			return;
		}
		if (
			editingHost.apiToken === SECRET_MASK &&
			!originalFileHosts.some((h) =>
				h.hostName === trimmedName &&
				h.apiURL.replace(/\/+$/, "") === editingHost.apiURL.trim().replace(/\/+$/, ""),
			)
		) {
			toast.error(
				`Enter the API token for "${trimmedName}" after changing the host name or API URL.`,
			);
			return;
		}
		const next = [...fileHosts];
		next[editingIndex] = { ...editingHost };
		setFileHosts(next);
		setEditingIndex(null);
		setEditingHost(EMPTY_HOST);
		setTestResults({});
	}

	function handleAddHost() {
		if (
			!newHost.hostName.trim() ||
			!newHost.apiURL.trim() ||
			!newHost.apiToken.trim()
		) {
			toast.error("Host name, API URL, and API token are all required");
			return;
		}
		const trimmedName = newHost.hostName.trim();
		if (envHosts.some((h) => h.hostName === trimmedName)) {
			toast.error(
				`Host name "${trimmedName}" is already defined via environment variable`,
			);
			return;
		}
		if (fileHosts.some((h) => h.hostName === trimmedName)) {
			toast.error(`Host name "${trimmedName}" already exists`);
			return;
		}
		setFileHosts([
			...fileHosts,
			{
				hostName: trimmedName,
				apiURL: newHost.apiURL.trim(),
				apiToken: newHost.apiToken.trim(),
			},
		]);
		setNewHost(EMPTY_HOST);
		setIsAdding(false);
		setTestResults({});
	}

	function handleTest(
		key: string,
		h: { hostName: string; apiURL: string },
	) {
		setTestingKey(key);
		testMutation.mutate(
			{ hostName: h.hostName, apiURL: h.apiURL },
			{
				onSuccess: (result) => {
					setTestResults((prev) => ({
						...prev,
						[key]: { success: result.success, message: result.message },
					}));
					setTestingKey(null);
				},
				onError: (err) => {
					setTestResults((prev) => ({
						...prev,
						[key]: { success: false, message: err.message },
					}));
					setTestingKey(null);
				},
			},
		);
	}

	function renderRow(
		h: { hostName: string; apiURL: string; apiToken: string },
		isEnvRow: boolean,
		fileIndex?: number,
	) {
		const testKey = `${isEnvRow ? "env" : "file"}-${h.hostName}`;
		const isEditing = !isEnvRow && editingIndex === fileIndex;

		if (isEditing && fileIndex !== undefined) {
			return (
				<tr key={testKey}>
					<Td>
						<Input
							aria-label="Host name"
							value={editingHost.hostName}
							onChange={(e) =>
								setEditingHost((prev) => ({
									...prev,
									hostName: e.target.value,
								}))
							}
							className="h-8"
						/>
					</Td>
					<Td>
						<Input
							aria-label="API URL"
							value={editingHost.apiURL}
							onChange={(e) =>
								setEditingHost((prev) => ({ ...prev, apiURL: e.target.value }))
							}
							className="h-8"
							placeholder="https://coolify.example.com"
						/>
					</Td>
					<Td>
						<Input
							aria-label="API token"
							value={editingHost.apiToken}
							onChange={(e) =>
								setEditingHost((prev) => ({
									...prev,
									apiToken: e.target.value,
								}))
							}
							className="h-8"
							placeholder="Leave masked to keep existing"
							type="password"
						/>
					</Td>
					<Td />
					<Td className="text-right">
						<div className="flex items-center justify-end gap-1">
							<Button variant="ghost" size="sm" onClick={handleSaveEdit}>
								Done
							</Button>
							<Button variant="ghost" size="sm" onClick={handleCancelEdit}>
								Cancel
							</Button>
						</div>
					</Td>
				</tr>
			);
		}

		return (
			<tr key={testKey}>
				<Td className="font-medium">
					<div className="flex flex-wrap items-center gap-2">
						<TruncatedValue value={h.hostName} className="max-w-36" />
						{isEnvRow && <EnvBadge />}
					</div>
				</Td>
				<Td className="font-mono text-muted-foreground">
					<TruncatedValue value={h.apiURL} className="max-w-48" />
				</Td>
				<Td className="text-muted-foreground">{SECRET_MASK}</Td>
				<Td>
					{testResults[testKey] && (
						<Outcome ok={testResults[testKey].success}>
							{testResults[testKey].message}
						</Outcome>
					)}
				</Td>
				<Td className="text-right">
					<div className="flex items-center justify-end gap-1">
						<Button
							variant="ghost"
							size="sm"
							disabled={hasChanges || updateMutation.isPending || testingKey !== null}
							onClick={() => handleTest(testKey, h)}
						>
							{testingKey === testKey ? <Spinner className="size-3" /> : "Test"}
						</Button>
						{!isEnvRow && fileIndex !== undefined && (
							<>
								<Button
									variant="ghost"
									size="sm"
									disabled={editingIndex !== null}
									onClick={() => handleStartEdit(fileIndex)}
								>
									Edit
								</Button>
								<Button
									variant="ghost"
									size="sm"
									disabled={editingIndex !== null}
									onClick={() => handleRemove(fileIndex)}
									className="text-destructive hover:text-destructive"
								>
									Remove
								</Button>
							</>
						)}
					</div>
				</Td>
			</tr>
		);
	}

	const allHosts = [
		...envHosts.map((h) => ({ ...h, isEnv: true as const })),
		...fileHosts.map((h, i) => ({
			...h,
			source: "file" as const,
			isEnv: false as const,
			fileIndex: i,
		})),
	];

	return (
		<SettingsSection
			title="Coolify hosts"
			description="Environment variable edits are written back to Coolify so they survive a redeploy."
		>
			<div className="space-y-4">
				{(isAdding || editingIndex !== null || hasChanges) && (
					<Note>Save your changes before testing the Coolify connection.</Note>
				)}
				{allHosts.length > 0 && (
					<SettingsTable>
						<THead>
							<Th>Name</Th>
							<Th>API URL</Th>
							<Th>Token</Th>
							<Th>Status</Th>
							<Th className="text-right">
								<span className="sr-only">Actions</span>
							</Th>
						</THead>
						<TBody>
							{allHosts.map((h) =>
								renderRow(h, h.isEnv, h.isEnv ? undefined : h.fileIndex),
							)}
						</TBody>
					</SettingsTable>
				)}

				{allHosts.length === 0 && !isAdding && (
					<Note>No Coolify hosts configured.</Note>
				)}

				{isAdding && (
					<Well>
						<div className="grid gap-3 sm:grid-cols-3">
							<Field id="new-coolify-name" label="Name">
								<Input
									id="new-coolify-name"
									name="hostName"
									value={newHost.hostName}
									onChange={(e) =>
										setNewHost((prev) => ({
											...prev,
											hostName: e.target.value,
										}))
									}
									placeholder="production"
									className="h-8"
								/>
							</Field>
							<Field
								id="new-coolify-url"
								label="API URL"
								hint={
									newHost.apiURL.trim().startsWith("http://") &&
									"Over http:// the token is sent unencrypted. Use it only on a trusted network."
								}
							>
								<Input
									id="new-coolify-url"
									name="apiURL"
									value={newHost.apiURL}
									onChange={(e) =>
										setNewHost((prev) => ({ ...prev, apiURL: e.target.value }))
									}
									placeholder="https://coolify.example.com"
									className="h-8"
								/>
							</Field>
							<Field id="new-coolify-token" label="API token">
								<Input
									id="new-coolify-token"
									name="apiToken"
									value={newHost.apiToken}
									onChange={(e) =>
										setNewHost((prev) => ({
											...prev,
											apiToken: e.target.value,
										}))
									}
									placeholder="Token"
									type="password"
									className="h-8"
								/>
							</Field>
						</div>
						<div className="mt-3 flex gap-1">
							<Button size="sm" variant="outline" onClick={handleAddHost}>
								Add
							</Button>
							<Button
								size="sm"
								variant="ghost"
								onClick={() => {
									setIsAdding(false);
									setNewHost(EMPTY_HOST);
								}}
							>
								Cancel
							</Button>
						</div>
					</Well>
				)}

				<div className="flex items-center gap-2">
					{!isAdding && (
						<Button
							variant="outline"
							size="sm"
							onClick={() => setIsAdding(true)}
						>
							Add host
						</Button>
					)}
					{hasChanges && (
						<SaveButton
							isPending={updateMutation.isPending}
							onClick={handleSave}
						/>
					)}
				</div>
			</div>
		</SettingsSection>
	);
}
