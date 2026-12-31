import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import Index from "./Index";

const mocks = vi.hoisted(() => ({
  containers: vi.fn(),
  stats: vi.fn(),
  mutate: vi.fn(),
}));

vi.mock("@/hooks/use-containers", () => ({
  useContainers: mocks.containers,
  useContainerAction: () => ({ mutate: mocks.mutate, isPending: false }),
}));
vi.mock("@/hooks/use-system-stats", () => ({ useSystemStats: mocks.stats }));

const row = { id: "abc", name: "gateway", state: "running", image: "api:1", host: "node-a", status: "Up" };
const renderPage = () => render(<MemoryRouter><Index /></MemoryRouter>);

describe("Mobile dashboard", () => {
  beforeEach(() => {
    mocks.mutate.mockReset();
    mocks.containers.mockReturnValue({ data: { containers: [row], readOnly: false } });
    mocks.stats.mockReturnValue({ isLoading: true });
  });

  it("separates details from named actions and requires confirmation to remove", async () => {
    renderPage();
    expect(screen.getByRole("link", { name: /gateway.*node-a/ })).toHaveAttribute("href", "/container/abc?host=node-a");
    const trigger = screen.getByRole("button", { name: "Remove gateway on node-a" });
    fireEvent.click(trigger);
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog).toHaveTextContent(/gateway.*node-a/);
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(mocks.mutate).not.toHaveBeenCalled();
    fireEvent.click(trigger);
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Remove" }));
    expect(mocks.mutate).toHaveBeenCalledTimes(1);
    expect(mocks.mutate).toHaveBeenCalledWith({ id: "abc", host: "node-a", action: "remove" }, expect.any(Object));
  });

  it("keeps details accessible and hides actions on read-only hosts", () => {
    mocks.containers.mockReturnValue({ data: { containers: [row], readOnly: true } });
    renderPage();
    expect(screen.getByRole("link", { name: /gateway.*node-a/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /gateway on node-a/ })).not.toBeInTheDocument();
  });

  it("keeps filter recovery available when a search has no matches", () => {
    renderPage();
    fireEvent.change(screen.getByRole("textbox", { name: "Search containers" }), { target: { value: "absent" } });
    expect(screen.getByText("No containers match these filters.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(screen.getByText("gateway")).toBeInTheDocument();
  });

  it("shows busy regions while loading and reports failures without fabricated counts", () => {
    const refetch = vi.fn();
    mocks.containers.mockReturnValue({ isLoading: true });
    const { container, rerender } = renderPage();
    expect(container.querySelectorAll('[aria-busy="true"]')).toHaveLength(2);
    mocks.containers.mockReturnValue({ error: new Error("Offline"), refetch });
    mocks.stats.mockReturnValue({ error: new Error("Offline"), refetch });
    rerender(<MemoryRouter><Index /></MemoryRouter>);
    expect(container.querySelector('[aria-busy="true"]')).toBeNull();
    expect(screen.queryByText("All (0)")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Retry statistics" }));
    fireEvent.click(screen.getByRole("button", { name: "Retry containers" }));
    expect(refetch).toHaveBeenCalledTimes(2);
  });
});
