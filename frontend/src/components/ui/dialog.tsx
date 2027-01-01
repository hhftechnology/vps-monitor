import type { ComponentProps, KeyboardEvent } from "react";
import { Dialog } from "@/design-system/components/Dialog";
import { cn } from "@/lib/utils";
export { Dialog };
export const DialogTitle = Dialog.Title;
export const DialogDescription = Dialog.Description;
export const DialogClose = Dialog.Close;
export function DialogHeader({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn("flex flex-col gap-2", className)} {...props} />;
}
export function DialogFooter({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn("flex flex-wrap justify-end gap-2", className)} {...props} />;
}
export function DialogContent({ children, onEscapeKeyDown, onKeyDown, ...props }: ComponentProps<typeof Dialog.Popup> & {
  onEscapeKeyDown?: (event: KeyboardEvent) => void;
}) {
  return <Dialog.Popup {...props} onKeyDown={event => {
    onKeyDown?.(event);
    if (event.key !== "Escape") return;
    if (!event.defaultPrevented) onEscapeKeyDown?.(event);
    if (event.defaultPrevented) {
      event.preventBaseUIHandler();
      event.stopPropagation();
    }
  }}>
    {children}
    <Dialog.Close className="absolute right-3 top-3" />
  </Dialog.Popup>;
}
