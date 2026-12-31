import { Capacitor } from "@capacitor/core";
import { toast } from "@/lib/notifications";
import { buildApiUrl, buildAuthHeaders, getAuthToken } from "./api-client";

const enabled = import.meta.env.VITE_ENABLE_PUSH_NOTIFICATIONS === "true";
let generation = 0;
let initialized = false;
let unsubscribe: (() => Promise<void>) | undefined;
let registration = Promise.resolve();

export async function initPushNotifications(onNavigate: (path: string) => void) {
  if (!Capacitor.isNativePlatform() || !enabled || initialized || !getAuthToken()) return;
  initialized = true;
  const current = ++generation;
  // Capture the authenticated endpoint before any asynchronous native calls.
  // Logout must remove the registration on the original server.
  const endpoint = buildApiUrl("/api/v1/devices/register");
  const headers = { ...buildAuthHeaders(), "Content-Type": "application/json" };
  const { PushNotifications } = await import("@capacitor/push-notifications");
  if (current !== generation) return;
  const permission = await PushNotifications.requestPermissions();
  if (current !== generation) return;
  if (permission.receive !== "granted") {
    initialized = false;
    return;
  }

  await PushNotifications.addListener("registration", token => {
    if (current !== generation) return;
    const body = JSON.stringify({ token: token.value, platform: Capacitor.getPlatform() });
    const request = async (method: string) => {
      const response = await fetch(endpoint, {
        headers, body, method, signal: AbortSignal.timeout(10000),
      });
      if (!response.ok) throw new Error("Device registration failed");
      return response;
    };
    registration = registration.then(async () => {
      if (current !== generation) return;
      await unsubscribe?.();
      unsubscribe = async () => { await request("DELETE"); };
      const response = await request("POST");
      if (!(await response.json()).enabled) unsubscribe = undefined;
    }).catch(() => { console.error("Device registration failed"); });
  });

  await PushNotifications.addListener("registrationError", () => {
    if (current === generation) console.error("Push registration failed");
  });
  await PushNotifications.addListener("pushNotificationReceived", notification => {
    if (current === generation) toast.info(notification.title ?? "Notification", { description: notification.body });
  });
  await PushNotifications.addListener("pushNotificationActionPerformed", action => {
    if (current !== generation) return;
    const data = action.notification.data;
    if (data?.container_id && data.host) {
      onNavigate(`/container/${encodeURIComponent(data.container_id)}?host=${encodeURIComponent(data.host)}`);
    } else {
      onNavigate(data?.route === "/scan-history" || data?.scan_image_ref ? "/scan-history" : "/alerts");
    }
  });
  if (current === generation) await PushNotifications.register();
}

export async function unregisterPushNotifications() {
  if (!initialized) return;
  initialized = false;
  ++generation;
  registration = registration.then(async () => {
    const remove = unsubscribe;
    unsubscribe = undefined;
    await remove?.();
  }).catch(() => { console.error("Could not remove device registration"); });
  const { PushNotifications } = await import("@capacitor/push-notifications");
  await PushNotifications.removeAllListeners();
  await registration;
}
