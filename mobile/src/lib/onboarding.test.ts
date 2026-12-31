import { describe, expect, it, beforeEach } from "vitest";

import {
  getWalkthroughCompleted,
  setWalkthroughCompleted,
  WALKTHROUGH_COMPLETED_KEY,
} from "./onboarding";

describe("onboarding persistence", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("persists walkthrough completion in storage", async () => {
    await setWalkthroughCompleted(true);

    expect(window.localStorage.getItem(WALKTHROUGH_COMPLETED_KEY)).toBe("true");
    await expect(getWalkthroughCompleted()).resolves.toBe(true);
  });
});
