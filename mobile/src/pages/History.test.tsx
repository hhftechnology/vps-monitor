import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";
import ScanHistory from "./ScanHistory";
import SbomHistory from "./SbomHistory";

const { query, permissions } = vi.hoisted(() => ({
  query: vi.fn(),
  permissions: vi.fn(),
}));

vi.mock("@/hooks/use-containers", () => ({ useContainers: permissions }));
vi.mock("@/features/scanner/hooks", () => ({
  useScanHistory: query, useSBOMHistory: query,
  useScannedImages: () => ({}), useSBOMedImages: () => ({}),
  useScanHistoryDetail: () => ({}), useSBOMHistoryDetail: () => ({}),
  useDeleteSBOMHistory: () => ({ isPending: false }),
}));

beforeEach(() => {
  permissions.mockReturnValue({ data: { readOnly: false } });
  query.mockReturnValue({
    data: {
      total: 1, results: [{
        id: "one", image_ref: "redis:7", host: "test", format: "spdx-json",
        component_count: 10, completed_at: 1, duration_ms: 2100,
        summary: { total: 2, unknown: 1, negligible: 1, high: 0, low: 0, medium: 0, critical: 0 },
      }],
    },
  });
});

it("keeps SBOM details and actions separate and disables deletion without writable access", () => {
  const view = <MemoryRouter><SbomHistory /></MemoryRouter>;
  const { container, unmount } = render(view);
  expect(screen.getByRole("button", { name: /redis:7/ })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Download" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Delete" })).toBeInTheDocument();
  expect(container.querySelector("button button")).toBeNull();
  unmount();
  permissions.mockReturnValue({ data: { readOnly: true } });
  render(view);
  expect(screen.queryByRole("button", { name: "Delete" })).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Download" })).toBeInTheDocument();
});

it("uses the selected image and host and shows every severity", () => {
  render(<MemoryRouter initialEntries={["/scan-history?image=redis%3A7&host=test"]}><ScanHistory /></MemoryRouter>);
  expect(query).toHaveBeenCalledWith(expect.objectContaining({ image: "redis:7", host: "test" }));
  expect(screen.getByText("1 Unknown")).toBeInTheDocument();
  expect(screen.getByText("1 Negligible")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
  expect(query).toHaveBeenLastCalledWith(expect.objectContaining({ image: undefined, host: undefined }));
});

it.each([ScanHistory, SbomHistory])("keeps outages distinct from empty results on %p", (History) => {
  const refetch = vi.fn();
  query.mockReturnValue({ isError: true, refetch });
  render(<MemoryRouter><History /></MemoryRouter>);
  expect(screen.getByRole("alert")).toHaveTextContent(/could not load/i);
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  expect(refetch).toHaveBeenCalledOnce();
});
