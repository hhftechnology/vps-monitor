import type { ComponentProps } from "react";
import { Select as Control } from "@/design-system/components/Select";

export const SelectItem = Control.Item;
export const SelectGroup = Control.Group;
export function Select<Value extends string>({ onValueChange, ...props }: Omit<ComponentProps<typeof Control>, "onValueChange"> & {
  onValueChange?: (value: Value) => void;
}) {
  return <Control {...props} onValueChange={value => {
    if (typeof value === "string") onValueChange?.(value as Value);
  }} />;
}
