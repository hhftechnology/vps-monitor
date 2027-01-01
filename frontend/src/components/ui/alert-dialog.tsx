import type { ComponentProps } from "react";
import { AlertDialog } from "@/design-system/components/AlertDialog";
import { Button } from "./button";
import { DialogFooter, DialogHeader } from "./dialog";
export { AlertDialog };
export const AlertDialogTitle = AlertDialog.Title;
export const AlertDialogDescription = AlertDialog.Description;
export const AlertDialogContent = AlertDialog.Popup;
export const AlertDialogHeader = DialogHeader;
export const AlertDialogFooter = DialogFooter;
export function AlertDialogAction(props: ComponentProps<typeof Button>) {
  return <AlertDialog.Close render={<Button {...props} />} />;
}
export function AlertDialogCancel(props: ComponentProps<typeof Button>) {
  return <AlertDialog.Close render={<Button variant="secondary" {...props} />} />;
}
