import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import Settings from "./Settings";

const apiClient = vi.hoisted(() => vi.fn<(path: string, options?: RequestInit) => Promise<unknown>>());
vi.mock("@/lib/api-client", () => ({ apiClient }));
vi.mock("@/components/Administration", () => ({ Administration: () => <div>Manage servers</div> }));
vi.mock("@/lib/notifications", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const base = {
  readOnly: { value: false },
  auth: { enabled: true },
  bot: { enabled: true, mode: "polling", telegramTokenConfigured: true, allowedChatId: "team" },
};
const scanner = {
  config: {
    grypeImage: "grype", trivyImage: "trivy", syftImage: "syft", defaultScanner: "grype",
    grypeArgs: "", trivyArgs: "", notifications: { onScanComplete: false, onBulkComplete: false },
  },
};

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><Settings /></QueryClientProvider>);
}

describe("Settings", () => {
  beforeEach(() => {
    apiClient.mockReset().mockImplementation(async (path) =>
      path === "/api/v1/settings" ? base : scanner,
    );
  });

  it("tests the saved settings without writing or dropping the scanner draft", async () => {
    renderPage();
    const field = await screen.findByLabelText("Grype image");
    fireEvent.change(field, { target: { value: "my-draft" } });
    fireEvent.click(screen.getByRole("button", { name: "Test notification" }));
    await waitFor(() => expect(apiClient).toHaveBeenCalledWith("/api/v1/settings/scan/test-notification", { method: "POST" }));
    expect(apiClient.mock.calls.some(([, options]) => options?.method === "PUT")).toBe(false);
    expect(field).toHaveValue("my-draft");
  });

  it("keeps administration available during a scanner outage and retries only the scanner", async () => {
    apiClient.mockImplementation(async (path) => {
      if (path.endsWith("/scan")) throw new Error("Scanner unavailable");
      return base;
    });
    renderPage();
    expect(await screen.findByText("Failed to load scanner settings")).toBeInTheDocument();
    expect(screen.getByText("Manage servers")).toBeInTheDocument();
    apiClient.mockResolvedValue(scanner);
    fireEvent.click(screen.getByRole("button", { name: "Retry scanner settings" }));
    expect(await screen.findByLabelText("Grype image")).toBeEnabled();
  });

  it("hides unavailable bot settings and blocks writes while permissions are unknown", async () => {
    apiClient.mockImplementation(async (path) => {
      if (path === "/api/v1/settings") throw new Error("No access");
      return scanner;
    });
    renderPage();
    expect(await screen.findByText("Failed to load administration and bot settings")).toBeInTheDocument();
    expect(screen.queryByLabelText("Telegram token")).not.toBeInTheDocument();
    expect(await screen.findByLabelText("Grype image")).toBeDisabled();
    expect(screen.getByRole("button", { name: "Test notification" })).toBeDisabled();
  });

  it("retains the stored Telegram token and refreshes bot fields on save", async () => {
    renderPage();
    const field = await screen.findByLabelText("Allowed chat ID");
    await waitFor(() => expect(field).toHaveValue("team"));
    fireEvent.change(field, { target: { value: "new-team" } });
    apiClient.mockResolvedValue({ ...base, bot: { ...base.bot, allowedChatId: "new-team" } });
    fireEvent.click(screen.getByRole("button", { name: "Save bot settings" }));
    await waitFor(() => expect(apiClient).toHaveBeenCalledWith("/api/v1/settings/bot", expect.objectContaining({
      method: "PUT", body: expect.stringContaining('"telegramToken":"••••••••"'),
    })));
    await waitFor(() => expect(apiClient.mock.calls.filter(([path]) => path === "/api/v1/settings")).toHaveLength(2));
    await waitFor(() => expect(screen.getByRole("button", { name: "Save bot settings" })).toBeDisabled());
    expect(field).toHaveValue("new-team");
  });
});
