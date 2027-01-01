import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Button } from "./button";
import { Dialog, DialogContent, DialogTitle } from "./dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "./dropdown-menu";
import { Select, SelectItem } from "./select";

describe("YADS controls", () => {
  beforeEach(() => {
    vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("runs a menu action once and closes the popup", async () => {
    const action = vi.fn();
    render(<DropdownMenu>
      <DropdownMenuTrigger asChild><Button>Actions</Button></DropdownMenuTrigger>
      <DropdownMenuContent><DropdownMenuItem onClick={action}>Inspect</DropdownMenuItem></DropdownMenuContent>
    </DropdownMenu>);
    fireEvent.click(screen.getByRole("button", { name: "Actions" }));
    fireEvent.click(await screen.findByRole("menuitem", {name: "Inspect"}));
    expect(action).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
  });

  it("uses labels for display and passes the selected identifier", async () => {
    const choose = vi.fn();
    render(<Select aria-label="Server" value="a" onValueChange={choose}>
      <SelectItem value="a">Primary</SelectItem>
      <SelectItem value="b">Secondary</SelectItem>
    </Select>);
    const trigger = screen.getByRole("combobox", { name: "Server" });
    expect(trigger.textContent).toContain("Primary");
    fireEvent.click(trigger);
    const option = await screen.findByRole("option", { name: "Secondary" });
    fireEvent.pointerDown(option, { pointerType: "mouse" });
    fireEvent.mouseDown(option);
    fireEvent.mouseUp(option);
    fireEvent.click(option, { detail: 1 });
    expect(choose).toHaveBeenCalledWith("b");
  });

  it("forwards Escape to a nested editor before closing the dialog", async () => {
    const changed = vi.fn();
    const escape = vi.fn(event => event.preventDefault());
    render(<Dialog open onOpenChange={changed}>
      <DialogContent onEscapeKeyDown={escape}><DialogTitle>Settings</DialogTitle></DialogContent>
    </Dialog>);
    const popup = await screen.findByRole("dialog");
    fireEvent.keyDown(popup, { key: "Escape" });
    expect(escape).toHaveBeenCalledTimes(1);
    expect(changed).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(changed.mock.calls.at(-1)?.[0]).toBe(false);
  });
});
