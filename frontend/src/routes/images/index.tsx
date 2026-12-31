import { AppHeader } from "@/components/app-header";
import { createFileRoute } from "@tanstack/react-router";

import { ImagesTable } from "@/features/images/components/images-table";
import { requireAuthIfEnabled } from "@/lib/auth-guard";

export const Route = createFileRoute("/images/")({
  beforeLoad: async () => {
    await requireAuthIfEnabled();
  },
  component: ImagesPage,
});

function ImagesPage() {
  return (
    <>
      <AppHeader />
      <main className="app-width px-4 py-8 sm:px-6 lg:px-8">
      <ImagesTable />
    </main>
    </>
  );
}
