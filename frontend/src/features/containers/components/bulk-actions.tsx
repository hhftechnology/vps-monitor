import { useState } from "react";
import { toast } from "@/lib/notifications";
import { AlertDialog } from "@/design-system/components/AlertDialog";
import { Button } from "@/design-system/components/Button";
import { removeContainer, restartContainer, startContainer, stopContainer } from "../api/container-actions";
import type { ContainerInfo } from "../types";
import { getSystemdUnit } from "./container-utils";

const actions = {Start: startContainer, Stop: stopContainer, Restart: restartContainer, Remove: removeContainer};
type Action = keyof typeof actions;

export function selectionKey(container: ContainerInfo) {
    return JSON.stringify([container.host, container.id]);
}

export function BulkActions({containers, onComplete}: {containers: ContainerInfo[]; onComplete: () => void}) {
    const [pending, setPending] = useState<{action: Action; targets: ContainerInfo[]} | null>(null);
    const [busy, setBusy] = useState(false);

    async function run() {
        if (!pending || busy) return;
        setBusy(true);
        const {action, targets} = pending;
        const results = await Promise.allSettled(targets.map(c => actions[action](c.id, c.host)));
        const failed = targets.filter((_, i) => results[i].status === "rejected");
        if (failed.length) {
            toast.error(`${action} failed on ${failed.map(c => c.host + "/" + c.names[0]).join(", ")}`);
        } else {
            toast.success(`${action} requested for ${targets.length} containers`);
        }
        setPending(null);
        setBusy(false);
        onComplete();
    }

    if (!containers.length && !pending) return null;
    return <div className="mb-4 flex flex-wrap items-center gap-2">
        <span>{containers.length} selected</span>
        {(Object.keys(actions) as Action[]).map(action =>
            <Button key={action} appearance={action === "Remove" ? "destructive" : "secondary"}
                disabled={busy || (action !== "Start" && containers.some(c => getSystemdUnit(c.labels)))}
                onClick={() => setPending({action, targets: containers})}>{action}</Button>)}
        <Button appearance="ghost" disabled={busy} onClick={onComplete}>Clear</Button>
        <AlertDialog open={!!pending} onOpenChange={open => { if (!open && !busy) setPending(null); }}>
            <AlertDialog.Popup>
                <AlertDialog.Title>{pending?.action} {pending?.targets.length} containers?</AlertDialog.Title>
                <AlertDialog.Description>{pending?.targets.map(c => c.host + "/" + c.names[0]).join(", ")}</AlertDialog.Description>
                <div className="flex justify-end gap-2">
                    <Button disabled={busy} appearance="secondary" onClick={() => setPending(null)}>Cancel</Button>
                    <Button disabled={busy} appearance={pending?.action === "Remove" ? "destructive" : "primary"} onClick={run}>{pending?.action} Containers</Button>
                </div>
            </AlertDialog.Popup>
        </AlertDialog>
    </div>
}
