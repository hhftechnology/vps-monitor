import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { apiClient } from "@/lib/api-client";
import Images from "./Images";
import Networks from "./Networks";
import Alerts from "./Alerts";

vi.mock("@/lib/api-client", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/api-client")>(),
  apiClient: vi.fn(),
}));
vi.mock("@/lib/notifications", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("@/components/AlertManagement", () => ({ AlertManagement: () => null }));

function renderPage(Page: typeof Networks) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <MemoryRouter>
      <QueryClientProvider client={client}>
        <Page />
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

const image = { id: "sha256:abc", repo_tags: ["example:1"], size: 1000, host: "node-a" };
const requests = vi.mocked(apiClient);
const deletes = () => requests.mock.calls.filter(([, options]) => options?.method === "DELETE");

describe("Resource actions", () => {
  beforeEach(() => {
    requests.mockReset();
    requests.mockImplementation(async (url) => {
      if (url === "/api/v1/images") return { images: [image], hosts: [image.host], readOnly: false };
      if (url === "/api/v1/settings/scan") return { config: {} };
      if (url.endsWith("/images")) return { images: [] };
      return { result: null };
    });
  });

  it("never sends a delete request on open or cancel", async () => {
    renderPage(Images);
    fireEvent.click(await screen.findByRole("button", { name: "Delete" }));
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog).toHaveTextContent("example:1");
    expect(dialog).toHaveTextContent("node-a");
    expect(deletes()).toHaveLength(0);
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    expect(deletes()).toHaveLength(0);
  });

  it.each([false, true])("deletes only the selected target after confirming force=%s", async (force) => {
    renderPage(Images);
    fireEvent.click(await screen.findByRole("button", { name: "Delete" }));
    const dialog = within(await screen.findByRole("alertdialog"));
    const checkbox = dialog.getByRole("checkbox", { name: /Force deletion/ });
    expect(checkbox).not.toBeChecked();
    if (force) fireEvent.click(checkbox);
    expect(deletes()).toHaveLength(0);
    fireEvent.click(dialog.getByRole("button", { name: force ? "Force delete" : "Delete image" }));
    await waitFor(() => expect(deletes()).toHaveLength(1));
    expect(deletes()[0][0]).toEqual(`/api/v1/images/sha256%3Aabc?force=${force}&host=node-a`);
  });

  it("renders network details as a keyboard accessible link", async () => {
    requests.mockResolvedValue({ networks: [{ id: "abc", host: "test & dev", name: "bridge" }] });
    renderPage(Networks);
    const link = await screen.findByRole("link", { name: /bridge/ });
    expect(link).toHaveAttribute("href", "/network/abc?host=test%20%26%20dev");
  });

  it.each([
    ["alerts", Alerts],
    ["networks", Networks],
    ["images", Images],
  ] as const)("offers retry without false empty content for %s", async (name, Page) => {
    requests.mockRejectedValue(new Error("Unavailable"));
    renderPage(Page);
    expect(screen.getByRole("status")).toHaveAttribute("aria-busy", "true");
    expect(await screen.findByText(`Failed to load ${name}`)).toBeInTheDocument();
    expect(screen.queryByText(/^No (networks|images|alerts)/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Retry" })).toBeEnabled();
  });
});
