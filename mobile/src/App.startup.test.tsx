import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/onboarding", () => ({
  WALKTHROUGH_COMPLETED_KEY: "vps-monitor-walkthrough-completed",
  ONBOARDING_EVENT: "vps-monitor-onboarding-updated",
  getWalkthroughCompleted: vi.fn(() => new Promise<boolean>(() => {})),
  setWalkthroughCompleted: vi.fn(),
}));

const { default: App } = await import("./App");

describe("App route guards", () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.localStorage.setItem("vps-monitor-token", "test-token");
    window.history.pushState({}, "", "/");
  });

  it("keeps rendering a boot screen while onboarding readiness is unresolved", async () => {
    render(<App />);

    expect(
      screen.getByText(/Starting VPS Monitor|Preparing your dashboard/),
    ).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText("Preparing your dashboard")).toBeInTheDocument();
    });

    expect(
      screen.getByText("Loading walkthrough state and startup preferences."),
    ).toBeInTheDocument();
    expect(screen.queryByText("Connect to your Docker host")).not.toBeInTheDocument();
  });
});
