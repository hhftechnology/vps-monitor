// Capacitor Background Runner task
// This runs in a minimal JS context with limited APIs
// Available: fetch, console, CapacitorNotifications, CapacitorKV

const connectionKey = "vps-monitor-background-connection";

addEventListener("syncConnection", (resolve, reject, details) => {
  if (details?.profile) CapacitorKV.set(connectionKey, JSON.stringify(details));
  else CapacitorKV.remove(connectionKey);
  CapacitorKV.remove("vps-monitor-alert-count");
  resolve();
});

function storedValue(key) {
  const saved = CapacitorKV.get(key);
  return typeof saved === "string" ? saved : saved?.value;
}

addEventListener("checkAlerts", async (resolve) => {
  try {
    const current = storedValue(connectionKey);
    if (!current) return;
    const { profile: connectionProfile, token } = JSON.parse(current);
    const apiUrl = connectionProfile?.baseUrl;
    if (!apiUrl) return;

    const headers = { "Content-Type": "application/json" };
    if (connectionProfile?.mode === "proxy-basic") {
      headers["Authorization"] = "Basic " + btoa(
        (connectionProfile.proxyUsername || "") + ":" + (connectionProfile.proxyPassword || ""),
      );
    } else if (token) {
      headers["Authorization"] = "Bearer " + token;
    }

    if (connectionProfile?.mode === "pangolin" && connectionProfile.pangolinToken) {
      const splitIndex = connectionProfile.pangolinToken.indexOf(".");
      if (splitIndex > 0 && splitIndex < connectionProfile.pangolinToken.length - 1) {
        headers["P-Access-Token-Id"] = connectionProfile.pangolinToken.slice(0, splitIndex);
        headers["P-Access-Token"] = connectionProfile.pangolinToken.slice(splitIndex + 1);
      }
    }

    const requestUrl = new URL(apiUrl + "/api/v1/alerts");
    if (connectionProfile?.mode === "proxy-basic" && token) {
      requestUrl.searchParams.set("token", token);
    }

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
