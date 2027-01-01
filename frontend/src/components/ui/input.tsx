import type { ComponentProps } from "react";
import { Input as Control } from "@/design-system/components/Input";

export function Input({ size: _size, ...props }: ComponentProps<"input">) {
  return <Control {...props} />;
}
