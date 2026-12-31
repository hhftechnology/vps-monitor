import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { toast } from "@/lib/notifications";
import { ImagePullDialog } from "./image-pull-dialog";

vi.mock("@/lib/notifications", () => ({
  toast: { success: vi.fn(), warning: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

async function openPull(hosts: string[]) {
  const onSelectedHostsChange = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ImagePullDialog
        isOpen
        onOpenChange={vi.fn()}
        hosts={hosts}
        selectedHosts={hosts}
        onSelectedHostsChange={onSelectedHostsChange}
      />
    </QueryClientProvider>
  );
  fireEvent.change(await screen.findByLabelText("Image Name"), { target: { value: "gateway" } });
  return screen.getByRole("button", { name: "Pull Image" });
}

describe("Image pull outcomes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  });

  afterEach(() => vi.unstubAllGlobals());

  it("names the target checkbox and avoids success on an HTTP error", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("Unavailable", { status: 503 })));
    const submit = await openPull(["node-a"]);
    expect(screen.getByRole("checkbox", { name: "node-a" })).toHaveAttribute("aria-checked", "true");
    fireEvent.click(submit);
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Image pull failed on node-a"));
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("reports mixed results by host", async () => {
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(new Response('{"status":"complete"}\n'))
      .mockResolvedValueOnce(new Response('{"error":"manifest missing"}\n')));
    fireEvent.click(await openPull(["node-a", "node-b"]));
    await waitFor(() => expect(toast.warning).toHaveBeenCalledWith(expect.stringContaining("node-b")));
    expect(screen.getByText("Completed on node-a")).toBeInTheDocument();
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("aborts the current request and never starts the next host on cancel", async () => {
    const request = vi.fn((_url: string, init: RequestInit) =>
      new Promise<Response>((_, reject) => {
        init.signal?.addEventListener("abort", () => reject(new DOMException("Cancelled", "AbortError")));
      })
    );
    vi.stubGlobal("fetch", request);
    fireEvent.click(await openPull(["node-a", "node-b"]));
    fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(toast.info).toHaveBeenCalledWith(expect.stringMatching(/cancelled/i)));
    expect(request).toHaveBeenCalledTimes(1);
    expect(request.mock.calls[0][1].signal?.aborted).toBe(true);
    expect(toast.success).not.toHaveBeenCalled();
  });
});
