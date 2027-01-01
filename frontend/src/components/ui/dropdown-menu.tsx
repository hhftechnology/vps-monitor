import type { ComponentProps, ReactElement } from "react";
import { Menu } from "@/design-system/components/Menu";
export const DropdownMenu = Menu;
export const DropdownMenuContent = Menu.Popup;
export const DropdownMenuGroup = Menu.Group;
export const DropdownMenuRadioGroup = Menu.RadioGroup;
export const DropdownMenuRadioItem = Menu.RadioItem;
export const DropdownMenuCheckboxItem = Menu.CheckboxItem;
export const DropdownMenuSeparator = Menu.Separator;
export function DropdownMenuLabel(props: ComponentProps<"div">) {
  return <div className="px-3 py-2 text-sm font-medium text-content-subtle" {...props} />;
}
export function DropdownMenuTrigger({ asChild, children, ...props }: ComponentProps<typeof Menu.Trigger> & { asChild?: boolean }) {
  return <Menu.Trigger {...props} render={asChild ? children as ReactElement : undefined}>{asChild ? undefined : children}</Menu.Trigger>;
}
export function DropdownMenuItem({ variant, inset, className, ...props }: ComponentProps<typeof Menu.Item> & {
  inset?: boolean; variant?: "default" | "destructive";
}) {
  return <Menu.Item {...props} destructive={variant === "destructive" || props.destructive}
    className={[className, inset && "pl-8"].filter(Boolean).join(" ")} />;
}
