import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  DownloadIcon,
  FileCheck2Icon,
  FileTextIcon,
  RefreshCcwIcon,
  SearchIcon,
  ShieldAlertIcon,
  ShieldCheckIcon,
  Trash2Icon,
} from "lucide-react";
import { toast } from "@/lib/notifications";

import { BulkScanDialog } from "@/features/scanner/components/bulk-scan-dialog";
import { SBOMDialog } from "@/features/scanner/components/sbom-dialog";
import { ScanDialog } from "@/features/scanner/components/scan-dialog";
import { useObservedSBOMJobs, useSBOMedImages, useScannedImages } from "@/features/scanner/hooks/use-scan-query";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

import { useImagesQuery, useRemoveImageMutation } from "../hooks/use-images-query";
import type { ImageInfo } from "../types";
import { ImagePullDialog } from "./image-pull-dialog";

function formatBytes(bytes: number): string {
  if (bytes === 0) return "0 B";
  const k = 1024;
  const sizes = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${(bytes / k ** i).toFixed(1)} ${sizes[i]}`;
}

function formatDate(timestamp: number): string {
  const date = new Date(timestamp * 1000);
  return date.toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function getImageDisplayName(image: ImageInfo): string {
  if (image.repo_tags && image.repo_tags.length > 0) {
    return image.repo_tags[0];
  }
  return image.id.replace("sha256:", "").slice(0, 12);
}

export function ImagesTable() {
  const { data, isLoading, error, refetch, isRefetching } = useImagesQuery();
  const removeImageMutation = useRemoveImageMutation();
  const { data: scannedImages } = useScannedImages();
  const { data: sbomedImages } = useSBOMedImages();

  const scannedSet = useMemo(() => {
    const set = new Set<string>();
    for (const img of scannedImages ?? []) {
      set.add(`${img.image_ref}::${img.host}`);
    }
    return set;
  }, [scannedImages]);

  const sbomedSet = useMemo(() => {
    const set = new Set<string>();
    for (const img of sbomedImages ?? []) {
      set.add(`${img.image_ref}::${img.host}`);
    }
    return set;
  }, [sbomedImages]);

  const [searchText, setSearchText] = useState("");
  const [isPullDialogOpen, setIsPullDialogOpen] = useState(false);
  const [selectedHosts, setSelectedHosts] = useState<string[]>([]);
  const [imageToDelete, setImageToDelete] = useState<{
    image: ImageInfo;
    host: string;
  } | null>(null);
  const [scanImage, setScanImage] = useState<ImageInfo | null>(null);
  const [sbomImage, setSbomImage] = useState<ImageInfo | null>(null);
  const [activeSBOMJobIds, setActiveSBOMJobIds] = useState<string[]>([]);
  const [bulkScanOpen, setBulkScanOpen] = useState(false);

  useObservedSBOMJobs(activeSBOMJobIds, (jobId) => {
    setActiveSBOMJobIds((prev) => prev.filter((activeJobId) => activeJobId !== jobId));
  });

  const allImages = useMemo(() => data?.images ?? [], [data?.images]);

  const hosts = data?.hosts ?? [];

  const filteredImages = useMemo(() => {
    if (!searchText) return allImages;
    const search = searchText.toLowerCase();
    return allImages.filter((img) => {
      const name = getImageDisplayName(img).toLowerCase();
      const id = img.id.toLowerCase();
      return name.includes(search) || id.includes(search);
    });
  }, [allImages, searchText]);

  const handleDelete = async () => {
    if (!imageToDelete) return;

    try {
      await removeImageMutation.mutateAsync({
        imageId: imageToDelete.image.id,
        host: imageToDelete.host,
        force: false,
      });
      toast.success("Image removed successfully");
    } catch (err) {
      toast.error(
        `Failed to remove image: ${err instanceof Error ? err.message : "Unknown error"}`
      );
    } finally {
      setImageToDelete(null);
    }
  };

  const openPullDialog = () => {
    setSelectedHosts(hosts.length > 0 ? [hosts[0]] : []);
    setIsPullDialogOpen(true);
  };

  if (isLoading) {
    return (
      <Card aria-busy="true" aria-label="Loading images" className="gap-4">
        <span role="status" className="sr-only">Loading images…</span>
        <Skeleton className="h-6 w-40" />
        <Skeleton className="h-10 w-full max-w-sm" />
        {[0, 1, 2].map((key) => <Skeleton key={key} className="h-12 w-full" />)}
      </Card>
    );
  }

  if (error) {
    return (
      <Card>
        <CardContent role="alert" className="space-y-3 px-0 py-8 text-center [overflow-wrap:anywhere]">
          <p className="text-destructive">Failed to load images: {error.message}</p>
          <Button variant="outline" disabled={isRefetching} onClick={() => refetch()}>Retry</Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <>
      <Card>
        <CardHeader className="min-w-0 grid-cols-1 px-0">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h1 className="text-xl font-semibold tracking-tight">Docker Images</h1>
            <div className="flex flex-wrap items-center gap-2">
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="outline"
                    size="icon"
                    aria-label="Refresh images"
                    onClick={() => refetch()}
                    disabled={isRefetching}
                  >
                    <RefreshCcwIcon
                      className={`size-4 ${isRefetching ? "animate-spin" : ""}`}
                    />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Refresh</TooltipContent>
              </Tooltip>
              {!data?.readOnly && (
                <>
                  <Button variant="outline" className="min-h-10" disabled={!allImages.length} onClick={() => setBulkScanOpen(true)}>
                    <ShieldCheckIcon className="size-4" />
                    Scan All
                  </Button>
                  <Button variant="default" className="min-h-10" onClick={openPullDialog}>
                    <DownloadIcon className="size-4" />
                    Pull Image
                  </Button>
                </>
              )}
            </div>
          </div>
          <div className="relative mt-2 min-w-0">
            <SearchIcon className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
            <Input
              aria-label="Search images"
              placeholder="Search images..."
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              className="pl-8"
            />
          </div>
        </CardHeader>
        <CardContent className="min-w-0 px-0">
          {data?.hostErrors?.map(({host, message}) => (
            <p role="status" className="mb-3 text-feedback-warning-foreground [overflow-wrap:anywhere]" key={host}>{host}: {message}</p>
          ))}
          {filteredImages.length === 0 ? (
            <div className="py-8 text-center text-muted-foreground">
              {searchText ? (
                <>
                  <p>No images match your search.</p>
                  <Button variant="ghost" onClick={() => setSearchText("")}>Clear search</Button>
                </>
              ) : data?.hostErrors.length ? "No images reported by reachable hosts." :
                data?.readOnly ? "No images found." : hosts.length ?
                  "No images yet. Pull an image to get started." : "Configure a Docker host in Settings."}
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Image</TableHead>
                  <TableHead>Host</TableHead>
                  <TableHead>Size</TableHead>
                  <TableHead>Created</TableHead>
                  {!data?.readOnly && <TableHead className="w-[180px]">Actions</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredImages.map((image) => (
                  <TableRow key={`${image.host}-${image.id}`}>
                    <TableCell>
                      <div className="flex flex-col gap-1">
                        <span className="font-medium">
                          {getImageDisplayName(image)}
                        </span>
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <span className="cursor-help font-mono text-xs text-muted-foreground">
                              {image.id.replace("sha256:", "").slice(0, 12)}
                            </span>
                          </TooltipTrigger>
                          <TooltipContent className="max-w-md">
                            {image.id}
                          </TooltipContent>
                        </Tooltip>
                      </div>
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline">{image.host}</Badge>
                    </TableCell>
                    <TableCell>{formatBytes(image.size)}</TableCell>
                    <TableCell>{formatDate(image.created)}</TableCell>
                    {!data?.readOnly && (
                      <TableCell>
                        <div className="flex items-center gap-1">
                          {scannedSet.has(`${getImageDisplayName(image)}::${image.host}`) ? (
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <Button variant="ghost" size="icon" asChild>
                                  <Link to="/scan-history" aria-label={`View scan results for ${getImageDisplayName(image)}`}>
                                    <ShieldCheckIcon className="size-4 text-feedback-success-foreground" />
                                  </Link>
                                </Button>
                              </TooltipTrigger>
                              <TooltipContent>View scan results</TooltipContent>
                            </Tooltip>
                          ) : (
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  aria-label={`Scan ${getImageDisplayName(image)} on ${image.host}`}
                                  onClick={() => setScanImage(image)}
                                >
                                  <ShieldAlertIcon className="size-4" />
                                </Button>
                              </TooltipTrigger>
                              <TooltipContent>Scan image</TooltipContent>
                            </Tooltip>
                          )}
                          {sbomedSet.has(`${getImageDisplayName(image)}::${image.host}`) ? (
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <Button variant="ghost" size="icon" asChild>
                                  <Link to="/sbom-history" aria-label={`View SBOM for ${getImageDisplayName(image)}`}>
                                    <FileCheck2Icon className="size-4 text-feedback-success-foreground" />
                                  </Link>
                                </Button>
                              </TooltipTrigger>
                              <TooltipContent>View SBOM</TooltipContent>
                            </Tooltip>
                          ) : (
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  aria-label={`Generate SBOM for ${getImageDisplayName(image)} on ${image.host}`}
                                  onClick={() => setSbomImage(image)}
                                >
                                  <FileTextIcon className="size-4" />
                                </Button>
                              </TooltipTrigger>
                              <TooltipContent>Generate SBOM</TooltipContent>
                            </Tooltip>
                          )}
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Button
                                variant="ghost"
                                size="icon"
                                aria-label={`Remove ${getImageDisplayName(image)} from ${image.host}`}
                                onClick={() =>
                                  setImageToDelete({
                                    image,
                                    host: image.host,
                                  })
                                }
                              >
                                <Trash2Icon className="size-4 text-destructive" />
                              </Button>
                            </TooltipTrigger>
                            <TooltipContent>Remove image</TooltipContent>
                          </Tooltip>
                        </div>
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <ImagePullDialog
        isOpen={isPullDialogOpen}
        onOpenChange={setIsPullDialogOpen}
        hosts={hosts}
        selectedHosts={selectedHosts}
        onSelectedHostsChange={setSelectedHosts}
      />

      <BulkScanDialog isOpen={bulkScanOpen} onOpenChange={setBulkScanOpen} />

      {scanImage && (
        <ScanDialog
          isOpen={!!scanImage}
          onOpenChange={(open) => {
            if (!open) setScanImage(null);
          }}
          imageRef={getImageDisplayName(scanImage)}
          host={scanImage.host}
        />
      )}

      {sbomImage && (
        <SBOMDialog
          isOpen={!!sbomImage}
          onOpenChange={(open) => {
            if (!open) setSbomImage(null);
          }}
          imageRef={getImageDisplayName(sbomImage)}
          host={sbomImage.host}
          onJobCreated={(jobId) => {
            setActiveSBOMJobIds((prev) => (
              prev.includes(jobId) ? prev : [...prev, jobId]
            ));
          }}
        />
      )}

      <AlertDialog
        open={!!imageToDelete}
        onOpenChange={(open) => !open && setImageToDelete(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove Image</AlertDialogTitle>
            <AlertDialogDescription className="[overflow-wrap:anywhere]">
              Are you sure you want to remove{" "}
              <span className="font-medium">
                {imageToDelete && getImageDisplayName(imageToDelete.image)}
              </span>{" "}
              from <span className="font-medium">{imageToDelete?.host}</span>?
              This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={removeImageMutation.isPending}
              onClick={handleDelete}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {removeImageMutation.isPending ? (
                <>
                  <Spinner className="size-4" />
                  Removing...
                </>
              ) : (
                "Remove"
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
