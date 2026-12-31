import type { ComponentProps, ReactElement } from "react";
import { Tooltip as Control } from "@/design-system/components/Tooltip";

export const TooltipProvider = Control.Provider;
export const Tooltip = Control.Root;
export function TooltipTrigger({ children, asChild, ...props }: ComponentProps<typeof Control.Trigger> & { asChild?: boolean }) {
  return <Control.Trigger {...props} render={asChild ? children as ReactElement : undefined}>{asChild ? undefined : children}</Control.Trigger>;
}
export function TooltipContent({ children, side, align, sideOffset = 6, ...props }: ComponentProps<typeof Control.Popup> & {
  side?: "top" | "bottom" | "right" | "left"; align?: "start" | "center" | "end"; sideOffset?: number;
}) {
  return <Control.Portal><Control.Positioner side={side} align={align} sideOffset={sideOffset} className="z-50">
    <Control.Popup {...props}>{children}</Control.Popup>
  </Control.Positioner></Control.Portal>;
}
