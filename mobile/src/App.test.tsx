import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

import App from "./App";

describe("App startup", () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.history.pushState({}, "", "/");
  });

  it("shows a visible startup state before rendering login on first launch", async () => {
    render(<App />);

    expect(
      screen.getByText(/Starting VPS Monitor|Preparing your dashboard/),
    ).toBeInTheDocument();

    expect(await screen.findByText("Connect to your Docker host")).toBeInTheDocument();
  });
});
