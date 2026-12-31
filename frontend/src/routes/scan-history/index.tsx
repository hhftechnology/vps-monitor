import { AppHeader } from "@/components/app-header";
import { createFileRoute } from "@tanstack/react-router";

import { ScanHistoryPage } from "@/features/scanner/components/scan-history-page";
import { requireAuthIfEnabled } from "@/lib/auth-guard";

export const Route = createFileRoute("/scan-history/")({
  beforeLoad: async () => {
    await requireAuthIfEnabled();
  },
  component: ScanHistoryRoute,
});

function ScanHistoryRoute() {
  return (
    <>
      <AppHeader />
      <main className="app-width px-4 py-8 sm:px-6 lg:px-8">
      <ScanHistoryPage />
    </main>
    </>
  );
}
