import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import SystemStatsGrid from "./SystemStatsGrid";

describe("SystemStatsGrid", () => {
  it("shows CPU physical cores and vCPU label when available", () => {
    render(
      <SystemStatsGrid
        stats={{
          hostname: "host-a",
          cpuLogical: 8,
          cpuPhysical: 4,
          cpuPercent: 5.91,
          memoryPercent: 53.73,
          memoryUsed: 1_073_741_824,
          memoryTotal: 2_147_483_648,
          diskPercent: 25.31,
          diskUsed: 12_556_713_164,
          diskTotal: 52_223_123_456,
        }}
        isLoading={false}
        containersRunning={2}
        containersTotal={3}
      />,
    );

    expect(screen.getByText("CPU")).toBeInTheDocument();
    expect(screen.getByText("4 cores • 8 vCPU")).toBeInTheDocument();
    expect(screen.getByText("5.9%")).toBeInTheDocument();
  });

  it("falls back to vCPU-only text when physical cores are missing", () => {
    render(
      <SystemStatsGrid
        stats={{
          hostname: "host-b",
          cpuLogical: 2,
          cpuPhysical: undefined,
          cpuPercent: 1.2,
          memoryPercent: 20,
          memoryUsed: 512,
          memoryTotal: 1024,
          diskPercent: 10,
          diskUsed: 100,
          diskTotal: 1000,
        }}
        isLoading={false}
      />,
    );

    expect(screen.getByText("2 vCPU")).toBeInTheDocument();
  });
});
