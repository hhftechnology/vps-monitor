import type { ComponentProps, ReactElement } from "react";
import { Popover } from "@/design-system/components/Popover";
export { Popover };
export const PopoverContent = Popover.Popup;
export function PopoverTrigger({ asChild, children, ...props }: ComponentProps<typeof Popover.Trigger> & { asChild?: boolean }) {
  return <Popover.Trigger {...props} render={asChild ? children as ReactElement : undefined}>{asChild ? undefined : children}</Popover.Trigger>;
}
