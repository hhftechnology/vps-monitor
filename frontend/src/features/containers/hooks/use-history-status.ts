import { useQuery } from "@tanstack/react-query";

import { getHistoryStatus } from "../api/get-history";

// Whether the server persists logs at all. The answer only changes on a server
// restart, so a successful status can be cached for the session. Callers
// must distinguish a failed lookup from an explicit disabled response.
export function useHistoryStatus(enabled = true) {
	return useQuery({
		queryKey: ["history", "status"],
		queryFn: getHistoryStatus,
		enabled,
		retry: false,
		staleTime: Number.POSITIVE_INFINITY,
		gcTime: Number.POSITIVE_INFINITY,
		refetchOnWindowFocus: false,
	});
}
