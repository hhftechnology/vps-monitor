import { AppHeader } from "@/components/app-header";
import { createFileRoute } from "@tanstack/react-router";

import { NetworksTable } from "@/features/networks/components/networks-table";
import { requireAuthIfEnabled } from "@/lib/auth-guard";

export const Route = createFileRoute("/networks/")({
  beforeLoad: async () => {
    await requireAuthIfEnabled();
  },
  component: NetworksPage,
});

function NetworksPage() {
  return (
    <>
      <AppHeader />
      <main className="app-width px-4 py-8 sm:px-6 lg:px-8">
      <NetworksTable />
    </main>
    </>
  );
}
