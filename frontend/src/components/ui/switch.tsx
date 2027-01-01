import type { ComponentProps } from "react";
import { Switch as Control } from "@/design-system/components/Switch";

export function Switch({ size: _size, ...props }: ComponentProps<typeof Control> & { size?: "sm" | "default" }) {
  return <Control {...props} />;
}
