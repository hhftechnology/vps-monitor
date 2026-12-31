import { testBot, testDiscordBot } from "../api/test-bot";
import { type UpdateBotPayload, updateBot } from "../api/update-bot";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { createApiToken } from "../api/create-api-token";
import { type CreateUserPayload, createUser } from "../api/create-user";
import { deleteApiToken } from "../api/delete-api-token";
import { deleteUser } from "../api/delete-user";
import { getApiTokens } from "../api/get-api-tokens";
import { getUsers } from "../api/get-users";
import { getRedaction, type RedactionConfig } from "../api/get-redaction";
import { getSettings } from "../api/get-settings";
import { previewRedaction } from "../api/preview-redaction";
import { testCoolifyHost } from "../api/test-coolify-host";
import { testDockerHost } from "../api/test-docker-host";
import { testDokployHost } from "../api/test-dokploy-host";
import { type UpdateAuthPayload, updateAuth } from "../api/update-auth";
import { updateCoolifyHosts } from "../api/update-coolify-hosts";
import { updateDockerHosts } from "../api/update-docker-hosts";
import {
	type DokployHostInput,
	updateDokployHosts,
} from "../api/update-dokploy-hosts";
import {
	type UpdateLogStoragePayload,
	updateLogStorage,
} from "../api/update-log-storage";
import { type UpdateOIDCPayload, updateOIDC } from "../api/update-oidc";
import { updateReadOnly } from "../api/update-read-only";
import { updateRedaction } from "../api/update-redaction";
import { type UpdateUserPayload, updateUser } from "../api/update-user";
import type { APITokenScope } from "../types";

const SETTINGS_KEY = ["settings"] as const;
const API_TOKENS_KEY = ["settings", "api-tokens"] as const;
const USERS_KEY = ["settings", "users"] as const;
const REDACTION_KEY = ["settings", "redaction"] as const;
const HISTORY_STATUS_KEY = ["history", "status"] as const;
// The container list carries the host set and the read-only flag.
const CONTAINERS_KEY = ["containers"] as const;
// An open environment panel is routed by whether its host has a connection.
const CONTAINER_ENV_KEY = ["container-env"] as const;

export function useSettings() {
	return useQuery({
		queryKey: SETTINGS_KEY,
		queryFn: getSettings,
		staleTime: 30_000,
	});
}

export function useUpdateDockerHosts() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (input: {
			hosts: { name: string; host: string }[];
			revision?: string;
		}) => updateDockerHosts(input.hosts, input.revision),
		// Settled, not success: a 409 means the list changed under the user, and
		// refetching remounts the section with the current hosts and revision.
		onSettled: () => {
			queryClient.invalidateQueries({ queryKey: SETTINGS_KEY });
			queryClient.invalidateQueries({ queryKey: CONTAINERS_KEY });
		},
	});
}

export function useUpdateCoolifyHosts() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (input: {
			hosts: { hostName: string; apiURL: string; apiToken: string }[];
			revision?: string;
		}) => updateCoolifyHosts(input.hosts, input.revision),
		// Settled, not success: a 409 means the list changed under the user, and
		// refetching remounts the section with the current hosts and revision.
		onSettled: () => {
			queryClient.invalidateQueries({ queryKey: SETTINGS_KEY });
			queryClient.invalidateQueries({ queryKey: CONTAINERS_KEY });
		},
	});
}

export function useUpdateDokployHosts() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (input: { hosts: DokployHostInput[]; revision?: string }) =>
			updateDokployHosts(input.hosts, input.revision),
		// Settled, not success: a 409 means the list changed under the user, and
		// refetching remounts the section with the current hosts and revision.
		onSettled: () => {
			queryClient.invalidateQueries({ queryKey: SETTINGS_KEY });
			queryClient.invalidateQueries({ queryKey: CONTAINERS_KEY });
			queryClient.invalidateQueries({ queryKey: CONTAINER_ENV_KEY });
		},
	});
}

export function useUpdateReadOnly() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (value: boolean) => updateReadOnly(value),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: SETTINGS_KEY });
			queryClient.invalidateQueries({ queryKey: CONTAINERS_KEY });
		},
	});
}

// The usage bar and the per-container cap text read their limits from
// /history/status, so that query is invalidated alongside the settings.
export function useUpdateLogStorage() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (payload: UpdateLogStoragePayload) => updateLogStorage(payload),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: SETTINGS_KEY });
			queryClient.invalidateQueries({ queryKey: HISTORY_STATUS_KEY });
		},
	});
}

export function useUpdateAuth() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (payload: UpdateAuthPayload) => updateAuth(payload),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: SETTINGS_KEY });
			queryClient.invalidateQueries({ queryKey: USERS_KEY });
		},
	});
}

export function useUpdateOIDC() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (payload: UpdateOIDCPayload) => updateOIDC(payload),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: SETTINGS_KEY });
		},
	});
}

export function useUsers() {
	return useQuery({
		queryKey: USERS_KEY,
		queryFn: getUsers,
		staleTime: 30_000,
	});
}

export function useCreateUser() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (payload: CreateUserPayload) => createUser(payload),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: USERS_KEY });
		},
	});
}

export function useUpdateUser() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: ({
			username,
			...payload
		}: UpdateUserPayload & { username: string }) =>
			updateUser(username, payload),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: USERS_KEY });
		},
	});
}

export function useDeleteUser() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (username: string) => deleteUser(username),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: USERS_KEY });
		},
	});
}

export function useApiTokens() {
	return useQuery({
		queryKey: API_TOKENS_KEY,
		queryFn: getApiTokens,
		staleTime: 30_000,
	});
}

export function useCreateApiToken() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: ({ name, scope }: { name: string; scope: APITokenScope }) =>
			createApiToken(name, scope),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: API_TOKENS_KEY });
		},
	});
}

export function useDeleteApiToken() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (prefix: string) => deleteApiToken(prefix),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: API_TOKENS_KEY });
		},
	});
}

export function useTestDockerHost() {
	return useMutation({
		mutationFn: ({ name, host }: { name: string; host: string }) =>
			testDockerHost(name, host),
	});
}

export function useTestCoolifyHost() {
	return useMutation({
		mutationFn: ({
			hostName,
			apiURL,
			apiToken,
		}: {
			hostName: string;
			apiURL: string;
			apiToken: string;
		}) => testCoolifyHost(hostName, apiURL, apiToken),
	});
}

export function useTestDokployHost() {
	return useMutation({
		mutationFn: (host: DokployHostInput) => testDokployHost(host),
	});
}

export function useRedaction() {
	return useQuery({
		queryKey: REDACTION_KEY,
		queryFn: getRedaction,
		staleTime: 30_000,
	});
}

export function useUpdateRedaction() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (config: RedactionConfig) => updateRedaction(config),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: REDACTION_KEY });
		},
	});
}

export function usePreviewRedaction() {
	return useMutation({
		mutationFn: ({
			config,
			sample,
		}: {
			config: RedactionConfig;
			sample: string;
		}) => previewRedaction(config, sample),
	});
}

export function useUpdateBot() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (payload: UpdateBotPayload) => updateBot(payload),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: SETTINGS_KEY });
		},
	});
}

export function useTestBot() {
	return useMutation({
		mutationFn: ({
			telegramToken,
			allowedChatId,
		}: {
			telegramToken: string;
			allowedChatId: string;
		}) => testBot(telegramToken, allowedChatId),
	});
}

export function useTestDiscordBot() {
	return useMutation({
		mutationFn: ({
			botToken,
			allowedChannelId,
		}: {
			botToken: string;
			allowedChannelId: string;
		}) => testDiscordBot(botToken, allowedChannelId),
	});
}
