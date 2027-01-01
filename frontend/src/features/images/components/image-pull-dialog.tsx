import { useEffect, useRef, useState } from "react";
import { DownloadIcon } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "@/lib/notifications";

import { Checkbox } from "@/design-system/components/Checkbox";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Spinner } from "@/components/ui/spinner";

import { pullImage } from "../api/pull-image";
import type { ImagePullProgress } from "../types";

interface ImagePullDialogProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  hosts: string[];
  selectedHosts: string[];
  onSelectedHostsChange: (hosts: string[]) => void;
}

export function ImagePullDialog({
  isOpen,
  onOpenChange,
  hosts,
  selectedHosts,
  onSelectedHostsChange,
}: ImagePullDialogProps) {
  const queryClient = useQueryClient();
  const [imageName, setImageName] = useState("");
  const [isPulling, setIsPulling] = useState(false);
  const [progress, setProgress] = useState<ImagePullProgress[]>([]);
  const abortControllerRef = useRef<AbortController | null>(null);

  const toggleHost = (host: string) => {
    if (selectedHosts.includes(host)) {
      onSelectedHostsChange(selectedHosts.filter((h) => h !== host));
    } else {
      onSelectedHostsChange([...selectedHosts, host]);
    }
  };

  useEffect(() => () => abortControllerRef.current?.abort(), []);

  const targets = selectedHosts.filter((host) => hosts.includes(host));

  const handlePull = async () => {
    if (!imageName.trim() || !targets.length || abortControllerRef.current) return;
    const controller = new AbortController();
    abortControllerRef.current = controller;
    setIsPulling(true);
    setProgress([]);
    let succeeded = 0;
    const failed: string[] = [];

    try {
      for (const host of targets) {
        setProgress((prev) => [...prev, { status: `Starting pull on ${host}…` }]);
        try {
          for await (const item of pullImage(
            { imageName: imageName.trim(), host },
            controller.signal
          )) {
            if (controller.signal.aborted) break;
            setProgress((prev) => [...prev, item]);
          }
          if (controller.signal.aborted) break;
          succeeded++;
          setProgress((prev) => [...prev, { status: `Completed on ${host}` }]);
        } catch (err) {
          if (controller.signal.aborted) break;
          failed.push(host);
          const reason = err instanceof Error ? err.message : "Unknown error";
          setProgress((prev) => [...prev, { status: `Error on ${host}: ${reason}` }]);
        }
      }

      if (controller.signal.aborted) {
        toast.info(`Image pull cancelled. Completed on ${succeeded} of ${targets.length} hosts.`);
      } else if (failed.length) {
        const message = `Image pull failed on ${failed.join(", ")}`;
        if (succeeded) toast.warning(`${message}. Completed on ${succeeded} of ${targets.length} hosts.`);
        else toast.error(message);
      } else {
        toast.success("Image pull completed");
      }
    } finally {
      abortControllerRef.current = null;
      setIsPulling(false);
      void queryClient.invalidateQueries({ queryKey: ["images"] });
    }
  };

  const handleCancel = () => abortControllerRef.current?.abort();

  const handleClose = (open: boolean) => {
    if (!open && isPulling) {
      handleCancel();
    }
    if (!open) {
      setImageName("");
      setProgress([]);
    }
    onOpenChange(open);
  };

  return (
    <Dialog open={isOpen} onOpenChange={handleClose}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader className="pr-9">
          <DialogTitle>Pull Docker Image</DialogTitle>
          <DialogDescription>
            Pull an image from a registry to one or more hosts
          </DialogDescription>
        </DialogHeader>

        <Dialog.Body className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="image-name">Image Name</Label>
            <Input
              id="image-name"
              placeholder="e.g., nginx:latest, ubuntu:22.04"
              value={imageName}
              onChange={(e) => setImageName(e.target.value)}
              disabled={isPulling}
            />
          </div>

          <fieldset className="min-w-0 space-y-2">
            <legend className="font-semibold">Target hosts</legend>
            {hosts.length === 0 && <p role="status">Configure a Docker host in Settings to pull images.</p>}
            {hosts.map((host) => (
              <Checkbox
                key={host}
                className="min-h-10 [overflow-wrap:anywhere]"
                label={host}
                checked={targets.includes(host)}
                disabled={isPulling}
                onCheckedChange={() => toggleHost(host)}
              />
            ))}
          </fieldset>

          {progress.length > 0 && (
            <div className="space-y-2">
              <Label>Progress</Label>
              <ScrollArea className="max-h-48 w-full rounded-md border bg-muted/30 p-3 [overflow-wrap:anywhere]">
                <div className="space-y-1 font-mono text-xs">
                  {progress.map((item, i) => (
                    <div key={i} className="flex flex-wrap gap-2">
                      {item.id && (
                        <span className="text-muted-foreground shrink-0">
                          [{item.id}]
                        </span>
                      )}
                      <span>{item.status}</span>
                      {item.progress && (
                        <span className="text-muted-foreground">
                          {item.progress}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              </ScrollArea>
            </div>
          )}
        </Dialog.Body>

        <DialogFooter className="items-center">
          {isPulling ? (
            <>
              <span role="status" className="mr-auto flex items-center gap-2">
                <Spinner className="size-4" />
                Pulling image…
              </span>
              <Button variant="destructive" onClick={handleCancel}>Cancel</Button>
            </>
          ) : (
            <>
              <Button variant="outline" onClick={() => handleClose(false)}>
                Close
              </Button>
              <Button
                onClick={handlePull}
                disabled={!imageName.trim() || targets.length === 0}
              >
                <DownloadIcon className="mr-2 size-4" />
                Pull Image
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
