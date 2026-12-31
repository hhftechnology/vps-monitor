import { useEffect, type EffectCallback } from "react";

/**
 * Runs an effect exactly once on mount (cleanup on unmount).
 *
 * Good use cases: DOM integration, third-party widget lifecycles, browser API subscriptions.
 * Bad use cases: data fetching (use React Query), deriving state, event handling.
 */
export function useMountEffect(effect: EffectCallback): void {
  useEffect(effect, []); // eslint-disable-line react-hooks/exhaustive-deps
}
