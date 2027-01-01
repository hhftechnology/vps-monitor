import { useRef } from "react";
import { Trash2Icon } from "lucide-react";
import { AlertDialog } from "@/design-system/components/AlertDialog";
import { Button } from "@/design-system/components/Button";

type DeleteHistoryActionProps = {
  kind: "scan" | "SBOM";
  image: string;
  host: string;
  disabled: boolean;
  onConfirm: () => void;
};

export function DeleteHistoryAction({ kind, image, host, disabled, onConfirm }: DeleteHistoryActionProps) {
  const cancel = useRef<HTMLButtonElement>(null);
  return (
    <AlertDialog>
      <AlertDialog.Trigger
        disabled={disabled}
        render={<Button
          appearance="ghost"
          size="large"
          className="w-10 px-0 text-feedback-danger-foreground"
          aria-label={`Delete ${kind} for ${image} on ${host}`}
          startIcon={Trash2Icon}
        />}
      />
      <AlertDialog.Popup initialFocus={cancel}>
        <AlertDialog.Title>Delete this {kind} result?</AlertDialog.Title>
        <AlertDialog.Body>
          <AlertDialog.Description className="break-all">
            Delete the report for {image} on {host}? This cannot be undone.
          </AlertDialog.Description>
        </AlertDialog.Body>
        <div className="flex justify-end gap-2 max-sm:flex-col-reverse">
          <AlertDialog.Close render={<Button ref={cancel} appearance="secondary">Cancel</Button>} />
          <AlertDialog.Close
            render={<Button appearance="destructive" disabled={disabled} onClick={onConfirm}>Delete</Button>}
          />
        </div>
      </AlertDialog.Popup>
    </AlertDialog>
  );
}
