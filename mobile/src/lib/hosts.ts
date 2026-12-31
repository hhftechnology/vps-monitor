type HostLike =
  | string
  | {
      name?: string;
      Name?: string;
      host?: string;
      Host?: string;
    };

function normalizeHostName(host: HostLike | null | undefined): string {
  if (typeof host === "string") {
    return host.trim();
  }

  if (!host) {
    return "";
  }

  const candidate = host.name ?? host.Name ?? host.host ?? host.Host ?? "";
  return candidate.trim();
}

export function normalizeHostNames(hosts: Array<HostLike | null | undefined>): string[] {
  const unique = new Set<string>();

  hosts.forEach((host) => {
    const normalized = normalizeHostName(host);
    if (normalized) {
      unique.add(normalized);
    }
  });

  return [...unique];
}
