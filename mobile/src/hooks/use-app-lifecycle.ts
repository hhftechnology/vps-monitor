import { useEffect } from "react";
import { Capacitor } from "@capacitor/core";
import { useQueryClient } from "@tanstack/react-query";

export function useAppLifecycle() {
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;

    let cleanup: (() => void) | undefined;

    (async () => {
      const { App } = await import("@capacitor/app");

      const handle = await App.addListener("appStateChange", ({ isActive }) => {
        if (isActive) {
          queryClient.invalidateQueries();
          document.dispatchEvent(new CustomEvent("app:resume"));
        } else {
          document.dispatchEvent(new CustomEvent("app:pause"));
        }
      });

      cleanup = () => handle.remove();
    })();

    return () => {
      cleanup?.();
    };
  }, [queryClient]);
}
