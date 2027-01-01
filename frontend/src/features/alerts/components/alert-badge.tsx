import { BellIcon } from "lucide-react";

import { Badge } from "@/components/ui/badge";

import { useAlertsQuery } from "../hooks/use-alerts-query";

export function AlertBadge() {
  const { data } = useAlertsQuery();

  const unacknowledgedCount = data?.alerts?.filter(
    (alert) => !alert.acknowledged
  ).length ?? 0;

  if (unacknowledgedCount === 0) {
    return <BellIcon className="size-4" />;
  }

  return (
    <span className="relative">
      <BellIcon className="size-4" />
      <Badge
        variant="destructive"
        className="absolute -top-2 -right-2 size-5 p-0 flex items-center justify-center text-xs"
      >
        {unacknowledgedCount > 9 ? "9+" : unacknowledgedCount}
      </Badge>
    </span>
  );
}
