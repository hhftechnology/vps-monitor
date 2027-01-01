import { AppHeader } from "@/components/app-header";
import { createFileRoute } from "@tanstack/react-router";

import { AlertsList } from "@/features/alerts/components/alerts-list";
import { requireAuthIfEnabled } from "@/lib/auth-guard";

export const Route = createFileRoute("/alerts/")({
  beforeLoad: async () => {
    await requireAuthIfEnabled();
  },
  component: AlertsPage,
});

function AlertsPage() {
  return (
    <>
      <AppHeader />
      <main className="app-width px-4 py-8 sm:px-6 lg:px-8">
      <AlertsList />
    </main>
    </>
  );
}
