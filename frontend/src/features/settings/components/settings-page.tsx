import { revealNavItem } from "@/lib/reveal-nav-item";
import { Button as ActionButton } from "@/design-system/components/Button";
import { parseAsStringLiteral, useQueryState } from "nuqs";

import { Skeleton } from "@/design-system/components/Skeleton";

import { useSettings } from "../hooks/use-settings";
import { ScannerSection } from "./scanner-section";
import { BotSection } from "./bot-section";
import { AlertsSection } from "./alerts-section";
import { ApiTokensSection } from "./api-tokens-section";
import { AuditLogSection } from "./audit-log-section";
import { AuthSection } from "./auth-section";
import { BackupsSection } from "./backups-section";
import { CollectionHealthSection } from "./collection-health-section";
import { DokployHostsSection } from "./dokploy-hosts-section";
import { CoolifyHostsSection } from "./coolify-hosts-section";
import { DockerHostsSection } from "./docker-hosts-section";
import { LogStorageSection } from "./log-storage-section";
import { OidcSection } from "./oidc-section";
import { ReadOnlySection } from "./read-only-section";
import { RedactionSection } from "./redaction-section";
import { ErrorNote } from "./settings-ui";
import { UsersSection } from "./users-section";

const SETTINGS_TABS = [
	"connections",
	"access",
	"alerts",
	"redaction",
	"storage",
	"backups",
	"audit",
	"health",
	"scanner",
	"bots",
] as const;
type SettingsTab = (typeof SETTINGS_TABS)[number];

const TAB_LABELS = {
	connections: "Connections",
	access: "Access",
	alerts: "Alerts",
	redaction: "Redaction",
	storage: "Log storage",
	backups: "Backups",
	audit: "Audit log",
	health: "Collection health",
	scanner: "Security scanner",
	bots: "Bots",
} satisfies Record<SettingsTab, string>;

const parseAsSettingsTab = parseAsStringLiteral(SETTINGS_TABS)
	.withDefault("connections")
	.withOptions({ history: "replace" });

// The same quiet link the app header uses, so the two navs read as one.
const navLinkClass =
	"inline-flex shrink-0 items-center rounded-md px-2.5 py-2 text-sm whitespace-nowrap sm:py-1.5 lg:w-full";

export function SettingsPage() {
	const [tab, setTab] = useQueryState("tab", parseAsSettingsTab);
	const { data, isLoading, error, refetch } = useSettings();

	return (
		<main className="app-width px-4 py-8 sm:px-6 lg:px-8">
			<div>
				<h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
				<p className="mt-1 max-w-prose text-pretty text-base/6 text-muted-foreground sm:text-sm/6">
					Hosts, access, alerts, redaction, storage, backups and the audit log.
					Anything set via environment variable is shown here but changes only
					with a restart.
				</p>
			</div>

			<div className="mt-6 grid min-w-0 grid-cols-1 sm:mt-8 lg:grid-cols-[11rem_minmax(0,1fr)] lg:gap-x-12">
				<nav
					aria-label="Settings sections"
					className="-mx-2.5 flex min-w-0 gap-0.5 overflow-x-auto border-b border-border/70 px-2.5 pb-3 lg:sticky lg:top-20 lg:mx-0 lg:flex-col lg:self-start lg:border-b-0 lg:px-0 lg:pb-0"
				>
					{SETTINGS_TABS.map((value) => {
						const isActive = value === tab;
						return (
							<ActionButton appearance="ghost"
								key={value}
								ref={isActive ? revealNavItem : undefined}
								type="button"
								aria-current={isActive ? "page" : undefined}
								onClick={() => void setTab(value)}
								className={`${navLinkClass} ${
									isActive
										? "bg-muted text-foreground"
										: "text-muted-foreground hover:text-foreground"
								}`}
							>
								{TAB_LABELS[value]}
							</ActionButton>
						);
					})}
				</nav>

				<div className="mt-6 w-full min-w-0 max-w-4xl lg:mt-0">
					{isLoading && (
						<div role="status" aria-busy="true" className="space-y-4">
							<span className="sr-only">Loading settings…</span>
							<Skeleton.Text className="max-w-40" />
							<Skeleton.Text className="max-w-md" />
							<Skeleton className="h-12 w-full" />
						</div>
					)}
					{error && (
						<div className="space-y-3">
							<ErrorNote>Failed to load settings. {error.message}</ErrorNote>
							<ActionButton appearance="secondary" onClick={() => void refetch()}>Retry settings</ActionButton>
						</div>
					)}
					{data && !error && (
						<div className="divide-y divide-border/70">
							{tab === "connections" && (
								<>
									<DockerHostsSection
										key={JSON.stringify(data.dockerHosts)}
										config={data.dockerHosts}
									/>
									<CoolifyHostsSection
										key={JSON.stringify(data.coolifyHosts)}
										config={data.coolifyHosts}
									/>
									{data.dokployHosts && (
										<DokployHostsSection
											key={JSON.stringify(data.dokployHosts)}
											config={data.dokployHosts}
											dockerHosts={data.dockerHosts.hosts.map((h) => h.name)}
										/>
									)}
								</>
							)}
							{tab === "access" && (
								<>
									<AuthSection
										key={String(data.auth.enabled)}
										config={data.auth}
									/>
									<UsersSection />
									{data.auth.oidc && (
										<OidcSection
											key={JSON.stringify(data.auth.oidc)}
											config={data.auth.oidc}
											authEnabled={data.auth.enabled}
										/>
									)}
									<ReadOnlySection config={data.readOnly} />
									<ApiTokensSection />
								</>
							)}
							{tab === "alerts" && <AlertsSection />}
                            {tab === "scanner" && <ScannerSection disabled={data.readOnly.value} />}
                            {tab === "bots" && <BotSection config={data.bot} disabled={data.readOnly.value} authEnabled={data.auth.enabled} />}
							{tab === "redaction" && (
								<RedactionSection
									onOpenStorage={() => void setTab("storage")}
								/>
							)}
							{tab === "storage" && (
								<LogStorageSection
									config={data.logStore}
									readOnly={data.readOnly.value}
								/>
							)}
							{tab === "backups" && (
								<BackupsSection readOnly={data.readOnly.value} />
							)}
							{tab === "audit" && <AuditLogSection />}
							{tab === "health" && <CollectionHealthSection />}
						</div>
					)}
				</div>
			</div>
		</main>
	);
}
