import { useCallback, useEffect, useState } from "react";

import {
  getWalkthroughCompleted,
  ONBOARDING_EVENT,
  setWalkthroughCompleted,
  WALKTHROUGH_COMPLETED_KEY,
} from "@/lib/onboarding";

export function useOnboarding() {
  const localValue = localStorage.getItem(WALKTHROUGH_COMPLETED_KEY);

  // Synchronous init — skip the boot screen entirely for returning users.
  const [isReady, setIsReady] = useState(localValue !== null);
  const [isCompleted, setIsCompleted] = useState(localValue === "true");

  useEffect(() => {
    if (localValue !== null) return; // already resolved synchronously

    let cancelled = false;
    const timeout = new Promise<boolean>((resolve) =>
      setTimeout(() => resolve(false), 5000)
    );

    void Promise.race([getWalkthroughCompleted(), timeout])
      .then((completed) => {
        if (cancelled) return;
        setIsCompleted(completed);
        setIsReady(true);
      })
      .catch(() => {
        if (cancelled) return;
        setIsReady(true);
      });

    return () => {
      cancelled = true;
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const onUpdated = (event: Event) => {
      const customEvent = event as CustomEvent<{ key?: string; value?: string }>;
      if (customEvent.detail?.key !== WALKTHROUGH_COMPLETED_KEY) return;
      setIsCompleted(customEvent.detail.value === "true");
      setIsReady(true);
    };

    window.addEventListener(ONBOARDING_EVENT, onUpdated);
    return () => window.removeEventListener(ONBOARDING_EVENT, onUpdated);
  }, []);

  const completeWalkthrough = useCallback(async () => {
    await setWalkthroughCompleted(true);
    setIsCompleted(true);
  }, []);

  const resetWalkthrough = useCallback(async () => {
    await setWalkthroughCompleted(false);
    setIsCompleted(false);
  }, []);

  return {
    isReady,
    isCompleted,
    completeWalkthrough,
    resetWalkthrough,
  };
}
