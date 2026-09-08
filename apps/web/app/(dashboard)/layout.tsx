import type { ReactNode } from 'react';

import { DemoBanner } from '@/components/layout/demo-banner';
import { Sidebar } from '@/components/layout/sidebar';
import { Topbar } from '@/components/layout/topbar';
import { apiFetch, apiFetchOrNull } from '@/lib/api';
import type { AuthUser, StoreSummary } from '@/types/api';

/**
 * The authenticated shell. `apiFetch` redirects to /login on a 401, so reaching
 * the render means there is a session; the store is optional because the
 * dashboard has to stay usable before any platform is connected.
 *
 * `/stores/current` rather than the first row of `/stores`: which store "the"
 * store is has exactly one definition, `StoreScopeService.resolve`, where a live
 * connection beats age. Reading a list and taking `[0]` re-implemented that rule
 * by accident and got it wrong — the seeded demo store is always the oldest, so
 * connecting the real store left this shell still naming the demo one and still
 * showing the "dados de demonstração" banner over real numbers.
 */
export default async function DashboardLayout({ children }: { children: ReactNode }) {
  const user = await apiFetch<AuthUser>('/auth/me');
  const store = await apiFetchOrNull<StoreSummary>('/stores/current');

  return (
    <div className="min-h-svh bg-background">
      <Sidebar />
      <div className="flex min-h-svh flex-col lg:pl-64">
        <Topbar user={user} storeName={store?.name ?? null} />
        {store?.isDemo ? <DemoBanner storeName={store.name} /> : null}
        <main className="mx-auto w-full max-w-[1400px] flex-1 p-6 lg:p-8">{children}</main>
      </div>
    </div>
  );
}
