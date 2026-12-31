import { Capacitor } from "@capacitor/core";

export const WALKTHROUGH_COMPLETED_KEY = "vps-monitor-walkthrough-completed";
export const ONBOARDING_EVENT = "vps-monitor-onboarding-updated";

async function getPreferences() {
  const { Preferences } = await import("@capacitor/preferences");
  return Preferences;
}

export async function getStoredPreference(key: string): Promise<string | null> {
  const localValue = localStorage.getItem(key);
  if (localValue !== null) {
    return localValue;
  }

  if (!Capacitor.isNativePlatform()) {
    return null;
  }

  try {
    const preferences = await getPreferences();
    const { value } = await preferences.get({ key });
    if (value !== null) {
      localStorage.setItem(key, value);
    }
    return value;
  } catch {
    return null;
  }
}

export async function setStoredPreference(key: string, value: string) {
  localStorage.setItem(key, value);
  window.dispatchEvent(new CustomEvent(ONBOARDING_EVENT, { detail: { key, value } }));

  if (!Capacitor.isNativePlatform()) {
    return;
  }

  try {
    const preferences = await getPreferences();
    await preferences.set({ key, value });
  } catch {
    // Non-critical fallback: localStorage still preserves the value on web.
  }
}

export async function getWalkthroughCompleted() {
  return (await getStoredPreference(WALKTHROUGH_COMPLETED_KEY)) === "true";
}

export async function setWalkthroughCompleted(completed: boolean) {
  await setStoredPreference(WALKTHROUGH_COMPLETED_KEY, completed ? "true" : "false");
}
