import type { ReactNode } from 'react';

import { DemoBanner } from '@/components/layout/demo-banner';
import { Sidebar } from '@/components/layout/sidebar';
import { Topbar } from '@/components/layout/topbar';
import { apiFetch, apiFetchOrNull } from '@/lib/api';
import type { AuthUser, StoreSummary } from '@/types/api';

/**
 * The authenticated shell. `apiFetch` redirects to /login on a 401, so reaching
 * the render means there is a session; the store list is optional because the
 * dashboard has to stay usable before any platform is connected.
 */
export default async function DashboardLayout({ children }: { children: ReactNode }) {
  const user = await apiFetch<AuthUser>('/auth/me');
  const stores = await apiFetchOrNull<StoreSummary[]>('/stores');
  const store = stores?.[0] ?? null;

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
