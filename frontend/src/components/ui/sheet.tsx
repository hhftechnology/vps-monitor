import type { ComponentProps } from "react";
import { Drawer } from "@/design-system/components/Drawer";
import { DialogFooter, DialogHeader } from "./dialog";
export const Sheet = Drawer;
export const SheetTitle = Drawer.Title;
export const SheetDescription = Drawer.Description;
export const SheetHeader = DialogHeader;
export const SheetFooter = DialogFooter;
export function SheetContent({ children, ...props }: ComponentProps<typeof Drawer.Popup>) {
  return <Drawer.Popup {...props}>{children}<Drawer.Close className="absolute right-3 top-3" /></Drawer.Popup>;
}
