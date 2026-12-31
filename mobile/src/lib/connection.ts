export type ConnectionMode = "direct" | "proxy-basic" | "pangolin";

export interface ConnectionProfile {
  mode: ConnectionMode;
  baseUrl: string;
  allowInsecure: boolean;
  proxyUsername: string;
  proxyPassword: string;
  pangolinToken: string;
  pangolinTokenParam: string;
}

export type ConnectionProfileDraft = ConnectionProfile;

export interface PangolinAccessTokenParts {
  id: string;
  token: string;
  combined: string;
}

export const DEFAULT_PANGOLIN_TOKEN_PARAM = "p_token";

export function createDefaultConnectionProfileDraft(): ConnectionProfileDraft {
  return {
    mode: "direct",
    baseUrl: "",
    allowInsecure: false,
    proxyUsername: "",
    proxyPassword: "",
    pangolinToken: "",
    pangolinTokenParam: DEFAULT_PANGOLIN_TOKEN_PARAM,
  };
}

export function normalizeUrlInput(value: string): string {
  return value.trim().replace(/\/+$/, "");
}

function hasUrlScheme(value: string): boolean {
  return /^[a-zA-Z][a-zA-Z\d+.-]*:\/\//.test(value);
}

function isValidHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

export function isExplicitHttpUrl(value: string): boolean {
  return normalizeUrlInput(value).toLowerCase().startsWith("http://");
}

export function parsePangolinAccessToken(value: string): PangolinAccessTokenParts | null {
  const trimmed = value.trim();
  const splitIndex = trimmed.indexOf(".");

  if (splitIndex <= 0 || splitIndex === trimmed.length - 1) {
    return null;
  }

  const id = trimmed.slice(0, splitIndex).trim();
  const token = trimmed.slice(splitIndex + 1).trim();

  if (!id || !token) {
    return null;
  }

  return {
    id,
    token,
    combined: `${id}.${token}`,
  };
}

export function normalizeConnectionProfileDraft(
  draft: Partial<ConnectionProfileDraft>,
): ConnectionProfileDraft {
  const defaults = createDefaultConnectionProfileDraft();

  return {
    mode: draft.mode ?? defaults.mode,
    baseUrl: normalizeUrlInput(draft.baseUrl ?? defaults.baseUrl),
    allowInsecure: draft.allowInsecure ?? defaults.allowInsecure,
    proxyUsername: (draft.proxyUsername ?? defaults.proxyUsername).trim(),
    proxyPassword: (draft.proxyPassword ?? defaults.proxyPassword).trim(),
    pangolinToken: (draft.pangolinToken ?? defaults.pangolinToken).trim(),
    pangolinTokenParam:
      (draft.pangolinTokenParam ?? defaults.pangolinTokenParam).trim() ||
      DEFAULT_PANGOLIN_TOKEN_PARAM,
  };
}

export function finalizeConnectionProfile(
  draft: ConnectionProfileDraft,
  baseUrl = draft.baseUrl,
): ConnectionProfile {
  return normalizeConnectionProfileDraft({
    ...draft,
    baseUrl,
  });
}

export function buildConnectionCandidates(rawUrl: string, allowInsecure: boolean): string[] {
  const normalized = normalizeUrlInput(rawUrl);
  if (!normalized) {
    return [];
  }

  const candidates = hasUrlScheme(normalized)
    ? [normalized]
    : [`https://${normalized}`, ...(allowInsecure ? [`http://${normalized}`] : [])];

  return candidates.filter(isValidHttpUrl);
}

export function isConnectionDraftComplete(draft: ConnectionProfileDraft): boolean {
  if (!draft.baseUrl) {
    return false;
  }

  if (draft.mode === "proxy-basic") {
    return Boolean(draft.proxyUsername && draft.proxyPassword);
  }

  if (draft.mode === "pangolin") {
    return Boolean(parsePangolinAccessToken(draft.pangolinToken));
  }

  return true;
}

export function serializeConnectionProfile(profile: ConnectionProfile): string {
  return JSON.stringify(finalizeConnectionProfile(profile));
}

export function parseStoredConnectionProfile(value: string | null): ConnectionProfile | null {
  if (!value) {
    return null;
  }

  try {
    const parsed = JSON.parse(value) as Partial<ConnectionProfile>;
    return finalizeConnectionProfile(normalizeConnectionProfileDraft(parsed));
  } catch {
    return null;
  }
}
