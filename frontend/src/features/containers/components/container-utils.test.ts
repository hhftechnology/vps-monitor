import { describe, expect, it } from "vitest";

import type { StoredContainer } from "../api/get-history";
import type { ContainerInfo } from "../types";
import {
	countContainerStates,
	findContainerByIdentifier,
	getComposeProject,
	getDeploymentOwner,
	getSystemdUnit,
	resolvePublishedHost,
	selectStackMembers,
	parseDurationSeconds,
	selectVisibleContainers,
	sortContainers,
	splitContainerStatus,
	synthesizeRemovedContainers,
} from "./container-utils";

function live(overrides: Partial<ContainerInfo> = {}): ContainerInfo {
	return {
		id: "abc123",
		names: ["/api"],
		image: "nginx:latest",
		image_id: "sha256:1",
		command: "nginx",
		created: 1_700_000_000,
		state: "running",
		status: "Up 2 hours",
		host: "local",
		...overrides,
	};
}

function stored(overrides: Partial<StoredContainer> = {}): StoredContainer {
	return {
		host: "local",
		name: "worker",
		storedBytes: 1_200_000,
		oldestTs: "2026-07-01T00:00:00Z",
		newestTs: "2026-07-02T00:00:00Z",
		removed: true,
		excluded: false,
		...overrides,
	};
}

describe("synthesizeRemovedContainers", () => {
	it("turns removed entries that are not live into dashboard rows", () => {
		const [row] = synthesizeRemovedContainers(
			[stored({ image: "worker:1.2" })],
			[live()],
		);

		expect(row).toMatchObject({
			id: "worker",
			names: ["/worker"],
			image: "worker:1.2",
			state: "removed",
			host: "local",
			storedBytes: 1_200_000,
			created: Math.floor(Date.parse("2026-07-01T00:00:00Z") / 1000),
		});
	});

	it("skips entries whose (host, name) is still live", () => {
		const rows = synthesizeRemovedContainers(
			[stored({ name: "api" })],
			[live({ names: ["/api"], host: "local" })],
		);

		expect(rows).toEqual([]);
	});

	it("keeps an entry when the same name is live on a different host", () => {
		const rows = synthesizeRemovedContainers(
			[stored({ name: "api", host: "remote" })],
			[live({ names: ["/api"], host: "local" })],
		);

		expect(rows).toHaveLength(1);
		expect(rows[0].host).toBe("remote");
	});

	it("skips entries that are not removed or are excluded", () => {
		const rows = synthesizeRemovedContainers(
			[
				stored({ name: "still-running", removed: false }),
				stored({ name: "ignored", excluded: true }),
			],
			[],
		);

		expect(rows).toEqual([]);
	});

	it("applies the compose project under both docker and podman labels", () => {
		const [row] = synthesizeRemovedContainers(
			[stored({ composeProject: "demostack" })],
			[],
		);

		expect(row.labels).toEqual({
			"com.docker.compose.project": "demostack",
			"io.podman.compose.project": "demostack",
		});
		expect(getComposeProject(row.labels)).toBe("demostack");
	});
});

describe("getSystemdUnit", () => {
	it("reads the Quadlet unit", () => {
		expect(getSystemdUnit({ PODMAN_SYSTEMD_UNIT: "web.service" })).toBe(
			"web.service",
		);
	});

	it("ignores the unit podman-compose stamps on every container", () => {
		expect(
			getSystemdUnit({ PODMAN_SYSTEMD_UNIT: "podman-compose@demo.service" }),
		).toBeUndefined();
	});
});

describe("getComposeProject", () => {
	it("reads the stack label set for Podman pods and Quadlet stacks", () => {
		expect(getComposeProject({ "io.vps-monitor.stack": "shop" })).toBe("shop");
	});

	it("prefers the compose project over the stack label", () => {
		expect(
			getComposeProject({
				"com.docker.compose.project": "demo",
				"io.vps-monitor.stack": "shop",
			}),
		).toBe("demo");
	});
});

describe("getDeploymentOwner", () => {
	it("names the platform over the Compose project it deploys with", () => {
		expect(
			getDeploymentOwner({
				labels: {
					"coolify.managed": "true",
					"com.docker.compose.project": "uuid",
				},
			})?.name,
		).toBe("Coolify");
		expect(
			getDeploymentOwner({
				platform: "dokploy",
				labels: { "com.docker.compose.project": "web" },
			})?.name,
		).toBe("Dokploy");
	});

	it("leaves Podman pods and hand-set stacks standalone", () => {
		expect(
			getDeploymentOwner({ labels: { "io.vps-monitor.stack": "shop" } }),
		).toBeUndefined();
	});
});

describe("selectVisibleContainers", () => {
	const liveContainers = [live()];
	const removedContainers = synthesizeRemovedContainers([stored()], []);

	it("hides removed containers from the default view", () => {
		expect(
			selectVisibleContainers(liveContainers, removedContainers, "all"),
		).toEqual(liveContainers);
	});

	it("hides removed containers from other state filters", () => {
		expect(
			selectVisibleContainers(liveContainers, removedContainers, "running"),
		).toEqual(liveContainers);
	});

	it("shows only removed containers when filtering by removed", () => {
		expect(
			selectVisibleContainers(liveContainers, removedContainers, "removed"),
		).toEqual(removedContainers);
	});
});

describe("countContainerStates", () => {
	it("counts live states and removed containers separately", () => {
		const counts = countContainerStates(
			[
				live({ id: "1", state: "running" }),
				live({ id: "2", state: "exited" }),
				live({ id: "3", state: "created" }),
			],
			synthesizeRemovedContainers(
				[stored({ name: "a" }), stored({ name: "b" })],
				[],
			),
			() => true,
		);

		expect(counts).toEqual({
			running: 1,
			exited: 1,
			paused: 0,
			restarting: 0,
			dead: 0,
			removed: 2,
			other: 1,
		});
	});

	it("respects the shared filter predicate", () => {
		const counts = countContainerStates(
			[live({ host: "remote" })],
			synthesizeRemovedContainers([stored({ host: "local" })], []),
			(container) => container.host === "local",
		);

		expect(counts.running).toBe(0);
		expect(counts.removed).toBe(1);
	});
});

describe("selectStackMembers", () => {
	it("includes removed containers that belong to the project", () => {
		const members = selectStackMembers(
			[
				live({
					id: "1",
					names: ["/web"],
					labels: { "com.docker.compose.project": "shop" },
				}),
				live({
					id: "2",
					names: ["/other"],
					labels: { "com.docker.compose.project": "blog" },
				}),
			],
			synthesizeRemovedContainers(
				[
					stored({ name: "worker", composeProject: "shop" }),
					stored({ name: "cache", composeProject: "blog" }),
				],
				[],
			),
			"shop",
		);

		expect(members.map((member) => member.names[0])).toEqual([
			"/web",
			"/worker",
		]);
	});

	it("matches removed members labelled by podman-compose", () => {
		const [removed] = synthesizeRemovedContainers(
			[stored({ name: "worker", composeProject: "shop" })],
			[],
		);
		removed.labels = { "io.podman.compose.project": "shop" };

		expect(selectStackMembers([], [removed], "shop")).toHaveLength(1);
	});

	it("returns nothing for a project with no members", () => {
		expect(selectStackMembers([live()], [], "shop")).toEqual([]);
	});
});

describe("splitContainerStatus", () => {
	const make = (state: string, status: string) => live({ state, status });

	// Every string here came off a real daemon while reviewing the dashboard.
	it.each([
		["running", "Up 47 hours", "Running", "47 hours", null],
		["running", "Up 3 minutes (healthy)", "Running", "3 minutes", null],
		[
			"running",
			"Up 3 minutes (health: starting)",
			"Running",
			"3 minutes",
			null,
		],
		["paused", "Up 22 seconds (Paused)", "Paused", "22 seconds", null],
		["exited", "Exited (0) 6 hours ago", "Exited (0)", "6 hours", 0],
		["exited", "Exited (137) 3 minutes ago", "Exited (137)", "3 minutes", 137],
		["exited", "Exited (1) 2 days ago", "Exited (1)", "2 days", 1],
		[
			"restarting",
			"Restarting (1) 24 seconds ago",
			"Restarting (1)",
			"24 seconds",
			1,
		],
	])("splits %s %j", (state, status, label, duration, exitCode) => {
		expect(splitContainerStatus(make(state, status))).toEqual({
			label,
			duration,
			exitCode,
		});
	});

	it("falls back to the state when there is no duration", () => {
		expect(splitContainerStatus(make("removed", ""))).toEqual({
			label: "Removed",
			duration: null,
			exitCode: null,
		});
		expect(splitContainerStatus(make("created", "Created"))).toEqual({
			label: "Created",
			duration: null,
			exitCode: null,
		});
	});
});

describe("resolvePublishedHost", () => {
	it("treats a local socket as the host the browser already reached", () => {
		expect(resolvePublishedHost("unix:///var/run/docker.sock", "box")).toBe(
			"box",
		);
		expect(resolvePublishedHost(undefined, "box")).toBe("box");
	});

	it("reads the machine out of remote addresses", () => {
		expect(resolvePublishedHost("ssh://deploy@example.com:22", "box")).toBe(
			"example.com",
		);
		expect(resolvePublishedHost("tcp://10.0.0.4:2375", "box")).toBe("10.0.0.4");
		expect(resolvePublishedHost("tcp://[::1]:2375", "box")).toBe("[::1]");
	});

	it("gives up rather than guess on an address it cannot read", () => {
		expect(resolvePublishedHost("weird://thing", "box")).toBeNull();
	});
});

describe("findContainerByIdentifier", () => {
	const onLocal = live({ id: "aaa111", names: ["/traefik"], host: "local" });
	const onRemote = live({ id: "bbb222", names: ["/traefik"], host: "remote" });

	it("uses the host to tell apart containers that share a name", () => {
		const both = [onLocal, onRemote];
		expect(findContainerByIdentifier(both, "traefik", "remote")).toBe(onRemote);
		expect(findContainerByIdentifier(both, "traefik")).toBe(onLocal);
		expect(findContainerByIdentifier(both, "traefik", "gone")).toBeUndefined();
	});

	it("still resolves old links that carry an ID", () => {
		expect(findContainerByIdentifier([onLocal, onRemote], "bbb2")).toBe(
			onRemote,
		);
	});
});

describe("sortContainers", () => {
	const api = live({ id: "a", names: ["/api"], created: 3, host: "beta" });
	const web = live({ id: "b", names: ["/Web"], created: 1, host: "alpha" });
	const db = live({
		id: "c",
		names: ["/db"],
		created: 2,
		state: "exited",
		status: "Exited (0) 3 days ago",
	});
	const names = (items: ContainerInfo[]) => items.map((c) => c.names[0]);

	it("sorts text keys without regard to case", () => {
		expect(names(sortContainers([web, db, api], "name", "asc", {}))).toEqual([
			"/api",
			"/db",
			"/Web",
		]);
		expect(names(sortContainers([api, web], "host", "asc", {}))).toEqual([
			"/Web",
			"/api",
		]);
	});

	it("sorts by usage and sinks rows without stats in both directions", () => {
		const stats = {
			a: {
				id: "a",
				host: "",
				cpu_percent: 5,
				memory_percent: 0,
				memory_used: 10,
				memory_limit: 0,
			},
			b: {
				id: "b",
				host: "",
				cpu_percent: 50,
				memory_percent: 0,
				memory_used: 1,
				memory_limit: 0,
			},
		};
		expect(names(sortContainers([db, api, web], "cpu", "desc", stats))).toEqual(
			["/Web", "/api", "/db"],
		);
		expect(names(sortContainers([db, api, web], "cpu", "asc", stats))).toEqual([
			"/api",
			"/Web",
			"/db",
		]);
		expect(
			names(sortContainers([db, api, web], "memory", "desc", stats)),
		).toEqual(["/api", "/Web", "/db"]);
	});

	it("sorts uptime by Docker's humanised duration", () => {
		expect(parseDurationSeconds("About an hour")).toBe(3600);
		expect(parseDurationSeconds("47 hours")).toBe(47 * 3600);
		expect(parseDurationSeconds(null)).toBeUndefined();
		expect(names(sortContainers([api, db], "uptime", "desc", {}))).toEqual([
			"/db",
			"/api",
		]);
	});
});
