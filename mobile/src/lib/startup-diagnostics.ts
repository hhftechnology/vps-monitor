const STARTUP_PREFIX = "[startup]";

let startupUiReady = false;
let fatalBootRendered = false;

function getErrorMessage(error: unknown) {
  if (error instanceof Error) {
    return error.message;
  }

  if (typeof error === "string") {
    return error;
  }

  try {
    return JSON.stringify(error);
  } catch {
    return "Unknown startup error";
  }
}

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function logStartupEvent(event: string, details: Record<string, unknown> = {}) {
  console.info(`${STARTUP_PREFIX} ${event}`, details);
}

export function markStartupUiReady() {
  startupUiReady = true;
  logStartupEvent("ui-ready");
}

export function renderFatalBootScreen(message: string) {
  if (fatalBootRendered) return;

  const root = document.getElementById("root");
  if (!root) return;

  fatalBootRendered = true;
  root.innerHTML = `
    <div style="min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px;background:hsl(40 30% 96%);color:hsl(0 20% 15%);font-family:'Space Grotesk',sans-serif;">
      <div style="width:min(100%,420px);border:1px solid hsl(35 20% 82%);border-radius:20px;padding:24px;background:hsl(40 25% 93% / 0.95);box-shadow:0 20px 40px rgba(42, 16, 24, 0.08);">
        <p style="margin:0 0 8px;font-size:13px;font-weight:600;letter-spacing:0.04em;text-transform:uppercase;color:hsl(348 60% 30%);">Startup error</p>
        <h1 style="margin:0 0 12px;font-size:24px;line-height:1.2;">VPS Monitor could not finish loading</h1>
        <p style="margin:0 0 12px;font-size:14px;line-height:1.6;color:hsl(0 10% 45%);">Check the startup logs for the first failure. This fallback rendered before the React app became interactive.</p>
        <pre style="margin:0;padding:12px;border-radius:14px;overflow:auto;background:hsl(40 30% 96%);font-size:12px;line-height:1.5;color:hsl(0 20% 15%);white-space:pre-wrap;">${escapeHtml(message)}</pre>
      </div>
    </div>
  `;
}

export function reportStartupError(
  event: string,
  error: unknown,
  options: { fatalBeforeReady?: boolean; extra?: Record<string, unknown> } = {},
) {
  const { fatalBeforeReady = false, extra = {} } = options;
  console.error(`${STARTUP_PREFIX} ${event}`, {
    ...extra,
    message: getErrorMessage(error),
    error,
  });

  if (fatalBeforeReady && !startupUiReady) {
    renderFatalBootScreen(getErrorMessage(error));
  }
}
