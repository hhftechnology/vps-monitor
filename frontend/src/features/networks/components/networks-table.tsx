import { useMemo, useState } from "react";
import {
  GlobeIcon,
  InfoIcon,
  LockIcon,
  RefreshCcwIcon,
  SearchIcon,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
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

import { useNetworksQuery } from "../hooks/use-networks-query";
import { NetworkDetailsSheet } from "./network-details-sheet";
import type { NetworkInfo } from "../types";

export function NetworksTable() {
  const { data, isLoading, error, refetch, isRefetching } = useNetworksQuery();

  const [searchText, setSearchText] = useState("");
  const [selectedNetwork, setSelectedNetwork] = useState<{
    network: NetworkInfo;
    host: string;
  } | null>(null);

  // Networks already come as flat array with host field
  const allNetworks = useMemo(() => {
    if (!data?.networks) return [];
    return data.networks;
  }, [data?.networks]);

  // Filter networks by search
  const filteredNetworks = useMemo(() => {
    if (!searchText) return allNetworks;
    const search = searchText.toLowerCase();
    return allNetworks.filter((net) => {
      const name = net.name.toLowerCase();
      const driver = net.driver.toLowerCase();
      return name.includes(search) || driver.includes(search);
    });
  }, [allNetworks, searchText]);

  if (isLoading) {
    return (
      <Card aria-busy="true" aria-label="Loading networks" className="gap-4">
        <span role="status" className="sr-only">Loading networks…</span>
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
          <p className="text-destructive">Failed to load networks: {error.message}</p>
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
            <h1 className="text-xl font-semibold tracking-tight">Docker Networks</h1>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="outline"
                  size="icon"
                  aria-label="Refresh networks"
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
          </div>
          <div className="relative mt-2 min-w-0">
            <SearchIcon className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
            <Input
              aria-label="Search networks"
              placeholder="Search networks..."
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
          {filteredNetworks.length === 0 ? (
            <div className="py-8 text-center text-muted-foreground">
              {searchText ? (
                <>
                  <p>No networks match your search.</p>
                  <Button variant="ghost" onClick={() => setSearchText("")}>Clear search</Button>
                </>
              ) : data?.hostErrors.length ? "No networks reported by reachable hosts." : "No networks found."}
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Host</TableHead>
                  <TableHead>Driver</TableHead>
                  <TableHead>Scope</TableHead>
                  <TableHead className="w-[80px]">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredNetworks.map((network) => (
                  <TableRow key={`${network.host}-${network.id}`}>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <span className="font-medium">{network.name}</span>
                        <span className="text-content-subtle">{network.subnets?.join(", ")}</span>
                        {network.internal ? (
                          <Tooltip>
                            <TooltipTrigger aria-label="Internal network">
                              <LockIcon className="size-3 text-muted-foreground" />
                            </TooltipTrigger>
                            <TooltipContent>Internal network</TooltipContent>
                          </Tooltip>
                        ) : (
                          <Tooltip>
                            <TooltipTrigger aria-label="External network">
                              <GlobeIcon className="size-3 text-muted-foreground" />
                            </TooltipTrigger>
                            <TooltipContent>External network</TooltipContent>
                          </Tooltip>
                        )}
                        {network.enable_ipv6 && (
                          <Badge variant="outline" className="text-xs">
                            IPv6
                          </Badge>
                        )}
                      </div>
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline">{network.host}</Badge>
                    </TableCell>
                    <TableCell>
                      <Badge variant="secondary">{network.driver}</Badge>
                    </TableCell>
                    <TableCell>{network.scope}</TableCell>
                    <TableCell>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label={`View details for ${network.name} on ${network.host}`}
                            onClick={() =>
                              setSelectedNetwork({
                                network,
                                host: network.host,
                              })
                            }
                          >
                            <InfoIcon className="size-4" />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent>View details</TooltipContent>
                      </Tooltip>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <NetworkDetailsSheet
        network={selectedNetwork?.network ?? null}
        host={selectedNetwork?.host ?? ""}
        isOpen={!!selectedNetwork}
        onOpenChange={(open) => !open && setSelectedNetwork(null)}
      />
    </>
  );
}
