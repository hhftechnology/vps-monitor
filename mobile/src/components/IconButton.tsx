import { Button, type ButtonProps } from "@/design-system/components/Button";
import { cn } from "@/design-system/lib/cn";

type IconButtonProps = ButtonProps & { "aria-label": string };

export function IconButton({ className, ...props }: IconButtonProps) {
  return (
    <Button
      appearance="ghost"
      {...props}
      className={cn("size-10 shrink-0 px-0 [&_svg]:shrink-0", className)}
    />
  );
}
