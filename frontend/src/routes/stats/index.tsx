import { AppHeader } from "@/components/app-header";
import { createFileRoute } from "@tanstack/react-router";

import { StatsPage } from "@/features/stats/components/stats-page";
import { requireAuthIfEnabled } from "@/lib/auth-guard";

export const Route = createFileRoute("/stats/")({
  beforeLoad: async () => {
    await requireAuthIfEnabled();
  },
  component: Stats,
});

function Stats() {
  return (
    <>
      <AppHeader />
      <main className="app-width px-4 py-8 sm:px-6 lg:px-8">
      <StatsPage />
    </main>
    </>
  );
}
