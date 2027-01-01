import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import Stats from "./Stats";

vi.mock("@/hooks/use-containers", () => ({
  useContainers: vi.fn(),
}));

vi.mock("@/hooks/use-container-stats-stream", () => ({
  useContainerStatsStream: vi.fn(() => ({
    stats: null,
    error: null,
    isConnected: false,
  })),
}));

const { useContainers } = await import("@/hooks/use-containers");

describe("Stats page", () => {
  beforeEach(() => {
    vi.mocked(useContainers).mockReturnValue({
      data: {
        containers: [
          { id: "one", name: "api", image: "nginx", state: "running", status: "Up", host: "host-a" },
          { id: "two", name: "db", image: "postgres", state: "exited", status: "Exited", host: "host-a" },
        ],
        hosts: ["host-a"],
        readOnly: false,
      },
      isLoading: false,
      error: null,
    } as ReturnType<typeof useContainers>);
  });

  it("shows running containers only", () => {
    render(<Stats />);

    expect(screen.getByText("Stats")).toBeInTheDocument();
    expect(screen.getByText("api")).toBeInTheDocument();
    expect(screen.queryByText("db")).not.toBeInTheDocument();
    expect(screen.getByText("1 running")).toBeInTheDocument();
  });
});
