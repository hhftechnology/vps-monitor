import { screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

describe("bootstrap", () => {
  beforeEach(() => {
    vi.resetModules();
    document.body.innerHTML = '<div id="root"></div>';
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders the app shell even when native init fails", async () => {
    vi.doMock("./App", () => ({
      default: () => <div>App shell</div>,
    }));

    vi.doMock("@capacitor/core", () => ({
      Capacitor: {
        isNativePlatform: () => true,
        getPlatform: () => "ios",
      },
    }));

    vi.doMock("@capacitor/splash-screen", () => {
      throw new Error("splash import failed");
    });

    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    const { startApp } = await import("./bootstrap");

    await startApp();

    expect(await screen.findByText("App shell")).toBeInTheDocument();
    await waitFor(() => {
      expect(consoleError).toHaveBeenCalled();
    });
  });

  it("registers both keyboard will/did listeners and toggles keyboard class", async () => {
    const listeners = new Map<string, () => void>();

    vi.doMock("@capacitor/core", () => ({
      Capacitor: {
        isNativePlatform: () => true,
        getPlatform: () => "android",
      },
    }));

    vi.doMock("@capacitor/splash-screen", () => ({
      SplashScreen: {
        hide: vi.fn(() => Promise.resolve()),
      },
    }));

    vi.doMock("@capacitor/status-bar", () => ({
      StatusBar: {
        setOverlaysWebView: vi.fn(() => Promise.resolve()),
        setStyle: vi.fn(() => Promise.resolve()),
        setBackgroundColor: vi.fn(() => Promise.resolve()),
      },
      Style: {
        Dark: "DARK",
      },
    }));

    vi.doMock("@capacitor/keyboard", () => ({
      Keyboard: {
        setAccessoryBarVisible: vi.fn(() => Promise.resolve()),
        addListener: vi.fn((eventName: string, callback: () => void) => {
          listeners.set(eventName, callback);
          return Promise.resolve({ remove: vi.fn() });
        }),
      },
    }));

    const { safeInitNative } = await import("./bootstrap");
    await safeInitNative();

    expect(listeners.has("keyboardWillShow")).toBe(true);
    expect(listeners.has("keyboardDidShow")).toBe(true);
    expect(listeners.has("keyboardWillHide")).toBe(true);
    expect(listeners.has("keyboardDidHide")).toBe(true);

    listeners.get("keyboardDidShow")?.();
    expect(document.body.classList.contains("keyboard-is-open")).toBe(true);

    listeners.get("keyboardWillHide")?.();
    expect(document.body.classList.contains("keyboard-is-open")).toBe(false);
  });
});
