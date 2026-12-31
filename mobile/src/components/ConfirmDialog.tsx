import { AlertDialog } from "@/design-system/components/AlertDialog";
import { Button } from "@/design-system/components/Button";

interface ConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  confirmLabel?: string;
  onConfirm: () => void;
  destructive?: boolean;
}

const ConfirmDialog = ({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel = "Confirm",
  onConfirm,
  destructive = false,
}: ConfirmDialogProps) => {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialog.Popup className="max-w-sm">
        <AlertDialog.Title>{title}</AlertDialog.Title>
        <AlertDialog.Body className="break-words"><AlertDialog.Description>{description}</AlertDialog.Description></AlertDialog.Body>
        <div className="flex shrink-0 flex-wrap justify-end gap-2">
          <Button appearance="secondary" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button appearance={destructive ? "destructive" : "primary"} onClick={() => {
            onConfirm();
            onOpenChange(false);
          }}>{confirmLabel}</Button>
        </div>
      </AlertDialog.Popup>
    </AlertDialog>
  );
};

export default ConfirmDialog;
