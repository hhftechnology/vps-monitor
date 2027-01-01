import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";

import { ScanResultsSummary } from "./scan-results-summary";

it("keeps low-priority findings visible and identifies unclassified counts", () => {
  render(<ScanResultsSummary summary={{
    critical: 0, high: 0, medium: 0, low: 0, negligible: 1, unknown: 1, total: 3,
  }} />);
  expect(screen.getByText("1 Negligible")).toBeInTheDocument();
  expect(screen.getByText("1 Unknown")).toBeInTheDocument();
  expect(screen.getByText("1 Other")).toBeInTheDocument();
  expect(screen.getByText("3 total")).toBeInTheDocument();
  expect(screen.queryByText(/no vulnerabilities/i)).not.toBeInTheDocument();
});
