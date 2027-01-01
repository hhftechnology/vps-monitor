import { cloneElement, type ComponentProps, type ReactElement } from "react";
import { Button as Control } from "@/design-system/components/Button";
import { cn } from "@/lib/utils";

type Variant = "default" | "secondary" | "outline" | "destructive" | "ghost" | "link";
type Size = "default" | "sm" | "lg" | "icon" | "icon-sm" | "icon-lg";
type Options = { variant?: Variant | null; size?: Size | null; className?: string };
export const activeControlClass = "data-[active=true]:bg-surface-background-subtle data-[active=true]:text-content-emphasized";
const appearances = { default: "primary", secondary: "secondary", outline: "secondary", destructive: "destructive", ghost: "ghost", link: "ghost" } as const;

export function buttonVariants({ size, variant, className }: Options = {}) {
  return cn("inline-flex items-center justify-center gap-2 rounded-md font-medium",
    variant === "ghost" ? "text-action-ghost-foreground hover:bg-action-ghost-background-hover" :
      "bg-action-secondary-background text-action-secondary-foreground",
    size === "sm" ? "h-6 px-2" : "h-8 px-3", className);
}

export function Button({ asChild, variant, size, className, children, ...props }:
  ComponentProps<"button"> & Options & { asChild?: boolean }) {
  const icon = size?.startsWith("icon");
  const style = cn("shrink-0 [&_svg]:size-4", icon && "px-0", size === "icon-sm" ? "size-8" : icon && "size-10",
    variant === "link" && "underline", className);
  if (asChild) {
    const element = children as ReactElement<{ className?: string }>;
    return cloneElement(element, { ...props, className: buttonVariants({ variant, size, className: cn(style, element.props.className) }) });
  }
  return <Control {...props} appearance={appearances[variant ?? "default"]}
    size={size === "sm" ? "small" : size === "lg" || size === "icon-lg" ? "large" : "default"}
    className={style}>{children}</Control>;
}
