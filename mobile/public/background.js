// Capacitor Background Runner task
// This runs in a minimal JS context with limited APIs
// Available: fetch, console, CapacitorNotifications, CapacitorKV

const connectionKey = "vps-monitor-background-direct";
const legacyKey = "vps-monitor-background-connection";

addEventListener("syncConnection", (resolve, reject, details) => {
  CapacitorKV.remove(legacyKey);
  const profile = details?.profile;
  const next = profile?.mode === "direct" && profile.baseUrl
    ? JSON.stringify({ baseUrl: profile.baseUrl, token: details.token })
    : null;
  if (!next || next !== storedValue(connectionKey)) {
    if (next) CapacitorKV.set(connectionKey, next);
    else CapacitorKV.remove(connectionKey);
    CapacitorKV.remove("vps-monitor-alert-count");
  }
  resolve();
});

function storedValue(key) {
  const saved = CapacitorKV.get(key);
  return typeof saved === "string" ? saved : saved?.value;
}

addEventListener("checkAlerts", async (resolve) => {
  try {
    // A scheduled check can run after an upgrade but before the UI boots.
    CapacitorKV.remove(legacyKey);
    const current = storedValue(connectionKey);
    if (!current) return;
    const { baseUrl: apiUrl, token } = JSON.parse(current);
    if (!apiUrl) return;

    const headers = { "Content-Type": "application/json" };
    if (token) headers.Authorization = "Bearer " + token;
    const requestUrl = new URL(apiUrl + "/api/v1/alerts");

    const res = await fetch(requestUrl.toString(), { headers: headers });
    if (!res.ok || storedValue(connectionKey) !== current) return;

    const data = await res.json();
    const unacked = data.unacknowledgedCount || 0;

    if (storedValue(connectionKey) !== current) return;
    const previous = Number(storedValue("vps-monitor-alert-count") || 0);
    if (unacked > 0 && unacked !== previous) {
      await CapacitorNotifications.schedule([
        {
          id: 1,
          title: "VPS Monitor",
          body: unacked + " unacknowledged alert" + (unacked > 1 ? "s" : ""),
          scheduleAt: new Date(Date.now() + 1000),
        },
      ]);
    }

    CapacitorKV.set("vps-monitor-alert-count", String(unacked));
  } catch {
    // The next scheduled check retries transient failures.
  } finally {
    resolve();
  }
});
