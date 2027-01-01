import { createRoot } from "react-dom/client";
import { Capacitor } from "@capacitor/core";

import App from "./App";
import {
  logStartupEvent,
  reportStartupError,
} from "./lib/startup-diagnostics";

export function attachStartupErrorHandlers() {
  const onError = (event: ErrorEvent) => {
    reportStartupError("window.error", event.error ?? event.message, {
      fatalBeforeReady: true,
      extra: {
        filename: event.filename,
        line: event.lineno,
        column: event.colno,
      },
    });
  };

  const onUnhandledRejection = (event: PromiseRejectionEvent) => {
    reportStartupError("window.unhandledrejection", event.reason, {
      fatalBeforeReady: true,
    });
  };

  window.addEventListener("error", onError);
  window.addEventListener("unhandledrejection", onUnhandledRejection);

  return () => {
    window.removeEventListener("error", onError);
    window.removeEventListener("unhandledrejection", onUnhandledRejection);
  };
}

export async function safeInitNative() {
  if (!Capacitor.isNativePlatform()) {
    logStartupEvent("native.init.skipped", { platform: "web" });
    return;
  }

  logStartupEvent("native.init.start", { platform: Capacitor.getPlatform() });

  try {
    const { SplashScreen } = await import("@capacitor/splash-screen");
    const { StatusBar } = await import("@capacitor/status-bar");
    const { Keyboard } = await import("@capacitor/keyboard");
    const onKeyboardShow = () => {
      document.body.classList.add("keyboard-is-open");
    };
    const onKeyboardHide = () => {
      document.body.classList.remove("keyboard-is-open");
    };

    const results = await Promise.allSettled([
      StatusBar.setOverlaysWebView({ overlay: true }),
      Keyboard.setAccessoryBarVisible({ isVisible: false }),
    ]);

    const keyboardEventNames = [
      "keyboardWillShow",
      "keyboardDidShow",
      "keyboardWillHide",
      "keyboardDidHide",
    ] as const;

    const keyboardResults = await Promise.allSettled([
      Keyboard.addListener("keyboardWillShow", onKeyboardShow),
      Keyboard.addListener("keyboardDidShow", onKeyboardShow),
      Keyboard.addListener("keyboardWillHide", onKeyboardHide),
      Keyboard.addListener("keyboardDidHide", onKeyboardHide),
    ]);

    results.forEach((result, index) => {
      if (result.status === "rejected") {
        const step = ["status-bar-overlay", "keyboard-accessory-bar"][index];
        reportStartupError("native.init.plugin-call", result.reason, {
          extra: { step },
        });
      }
    });

    keyboardResults.forEach((result, index) => {
      if (result.status === "rejected") {
        reportStartupError("native.init.keyboard-listener", result.reason, {
          extra: { eventName: keyboardEventNames[index] },
        });
      }
    });

    SplashScreen.hide().catch((error) => {
      reportStartupError("native.init.splash-hide", error);
    });

    logStartupEvent("native.init.complete", { platform: Capacitor.getPlatform() });
  } catch (error) {
    reportStartupError("native.init", error);
  }
}

export async function startApp() {
  attachStartupErrorHandlers();

  const rootElement = document.getElementById("root");
  if (!rootElement) {
    reportStartupError("react.root.missing", "Missing #root element", {
      fatalBeforeReady: true,
    });
    return;
  }

  try {
    createRoot(rootElement).render(<App />);
    logStartupEvent("react.render.started");
  } catch (error) {
    reportStartupError("react.render", error, {
      fatalBeforeReady: true,
    });
    return;
  }

  await safeInitNative();
}
