import type { ComponentProps } from "react";
import { Badge as Control } from "@/design-system/components/Badge";

export function Badge({ variant, ...props }: ComponentProps<"span"> & {
  variant?: "default" | "secondary" | "outline" | "destructive" | null;
}) {
  return <Control {...props} color={variant === "destructive" ? "red" : variant === "default" ? "blue" : "neutral"} />;
}
