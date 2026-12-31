import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { ScannerSection } from "./scanner-section";

const calls = vi.hoisted(() => ({ test: vi.fn(), save: vi.fn() }));
vi.mock("@/features/scanner/hooks/use-scan-query", () => {
  const data = {
    grypeImage: "grype", trivyImage: "trivy", syftImage: "syft", defaultScanner: "grype",
    grypeArgs: "", trivyArgs: "", notifications: { onScanComplete: false, onBulkComplete: false },
    autoScan: { enabled: false },
  };
  return {
    useScannerConfig: () => ({ data }),
    useUpdateScannerConfig: () => ({ mutateAsync: calls.save }),
    useTestScanNotification: () => ({ mutateAsync: calls.test }),
  };
});
vi.mock("@/lib/notifications", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

it("tests notifications using saved settings without submitting scanner edits", async () => {
  render(<ScannerSection />);
  const field = await screen.findByLabelText("Grype image") as HTMLInputElement;
  fireEvent.change(field, { target: { value: "pending" } });
  fireEvent.click(screen.getByRole("button", { name: /test notification/i }));
  await waitFor(() => expect(calls.test).toHaveBeenCalledOnce());
  expect(calls.save).not.toHaveBeenCalled();
  expect(field.value).toBe("pending");
});
