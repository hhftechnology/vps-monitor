import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Route } from "@/routes/search";

const status = vi.hoisted(() => vi.fn());

vi.mock("@/components/app-header", () => ({ AppHeader: () => null }));
vi.mock("./log-viewer/log-viewer", () => ({ LogViewer: () => <div>Stored entries</div> }));
vi.mock("./log-viewer/use-log-view-state", () => ({ useUrlLogViewState: () => ({}) }));
vi.mock("../hooks/use-history-status", () => ({ useHistoryStatus: status }));

const SearchPage = Route.options.component!;

describe("Log search availability", () => {
	it("keeps a pending status distinct from disabled storage", () => {
		status.mockReturnValue({ isPending: true });
		render(<SearchPage />);
		expect(screen.getByLabelText("Stored logs")).toHaveAttribute("aria-busy", "true");
		expect(screen.queryByText(/persistence is off/)).toBeNull();
	});

	it("offers retry on failure without claiming that storage is off", () => {
		const refetch = vi.fn();
		status.mockReturnValue({ isError: true, refetch });
		render(<SearchPage />);
		expect(screen.queryByText(/persistence is off/)).toBeNull();
		fireEvent.click(screen.getByRole("button", { name: "Retry" }));
		expect(refetch).toHaveBeenCalledOnce();
	});

	it("shows the storage guidance only when the server confirms disabled storage", () => {
		status.mockReturnValue({ data: { enabled: false } });
		render(<SearchPage />);
		expect(screen.getByText(/persistence is off/)).toBeInTheDocument();
	});
});
