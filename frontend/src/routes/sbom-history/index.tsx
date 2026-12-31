import { AppHeader } from "@/components/app-header";
import { createFileRoute } from "@tanstack/react-router";

import { SBOMHistoryPage } from "@/features/scanner/components/sbom-history-page";
import { requireAuthIfEnabled } from "@/lib/auth-guard";

export const Route = createFileRoute("/sbom-history/")({
  beforeLoad: async () => {
    await requireAuthIfEnabled();
  },
  component: SBOMHistoryRoute,
});

function SBOMHistoryRoute() {
  return (
    <>
      <AppHeader />
      <main className="app-width px-4 py-8 sm:px-6 lg:px-8">
      <SBOMHistoryPage />
    </main>
    </>
  );
}
