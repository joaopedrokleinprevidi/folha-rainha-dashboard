import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowLeft, TriangleAlert } from 'lucide-react';

import { IntegrationBanner } from '@/components/settings/integration-banner';
import { NuvemshopCard } from '@/components/settings/nuvemshop-card';
import { SyncRunsTable } from '@/components/settings/sync-runs-table';
import { PageHeader } from '@/components/shared/page-header';
import { apiFetch } from '@/lib/api';
import type { IntegrationStatus, SyncRunSummary } from '@/types/api';

export const metadata: Metadata = {
  title: 'Integrações',
  description: 'Conecte a Nuvemshop, sincronize os dados e acompanhe o histórico de execuções.',
};

/** Rendered when the API has no entry for the platform at all. */
const NUVEMSHOP_FALLBACK: IntegrationStatus = {
  platform: 'NUVEMSHOP',
  configured: false,
  connected: false,
  status: null,
  storeId: null,
  storeName: null,
  storeDomain: null,
  scope: null,
  connectedAt: null,
  lastSyncedAt: null,
  lastError: null,
  lastSyncRun: null,
};

interface IntegrationsPageProps {
  searchParams: Promise<{ connected?: string | string[]; error?: string | string[] }>;
}

export default async function IntegrationsPage({ searchParams }: IntegrationsPageProps) {
  const params = await searchParams;
  const connected = first(params.connected) === '1';
  const errorCode = first(params.error);

  let integrations: IntegrationStatus[];
  let runs: SyncRunSummary[];

  try {
    [integrations, runs] = await Promise.all([
      apiFetch<IntegrationStatus[]>('/integrations'),
      apiFetch<SyncRunSummary[]>('/integrations/sync-runs?limit=20'),
    ]);
  } catch (error) {
    if (isFrameworkControlFlow(error)) throw error;
    return (
      <>
        <IntegrationsHeader />
        <div className="flex items-start gap-3 rounded-xl border border-destructive/25 bg-destructive/10 px-4 py-3.5">
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden />
          <div className="space-y-0.5">
            <p className="text-sm font-medium text-destructive">
              Não foi possível carregar as integrações
            </p>
            <p className="text-sm text-foreground">
              A API não respondeu. Verifique se o serviço está no ar e recarregue a página.
            </p>
          </div>
        </div>
      </>
    );
  }

  const nuvemshop =
    integrations.find((entry) => entry.platform === 'NUVEMSHOP') ?? NUVEMSHOP_FALLBACK;

  return (
    <>
      <IntegrationsHeader />

      <div className="grid max-w-4xl gap-6 *:min-w-0">
        <IntegrationBanner connected={connected} errorCode={errorCode} />

        <NuvemshopCard status={nuvemshop} />

        <section className="space-y-3">
          <div className="space-y-1">
            <h2 className="font-display text-lg text-foreground">Histórico de sincronizações</h2>
            <p className="text-sm text-muted-foreground">
              As 20 execuções mais recentes, com o que foi criado ou atualizado em cada uma.
            </p>
          </div>
          <SyncRunsTable runs={mergeRuns(nuvemshop.lastSyncRun, runs)} />
        </section>
      </div>
    </>
  );
}

function IntegrationsHeader() {
  return (
    <>
      <Link
        href="/settings"
        className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
      >
        <ArrowLeft className="size-4" aria-hidden />
        Configurações
      </Link>
      <PageHeader
        title="Integrações"
        description="Conecte a loja à plataforma para trazer produtos, pedidos, clientes e estoque automaticamente."
      />
    </>
  );
}

/**
 * `lastSyncRun` can be fresher than the list when a run started between the two
 * queries, so it is folded in and de-duplicated by id.
 */
function mergeRuns(lastRun: SyncRunSummary | null, runs: SyncRunSummary[]): SyncRunSummary[] {
  if (!lastRun) return runs;
  if (runs.some((run) => run.id === lastRun.id)) return runs;
  return [lastRun, ...runs];
}

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/** `redirect()` and `notFound()` signal by throwing; they must not be caught. */
function isFrameworkControlFlow(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'digest' in error &&
    typeof (error as { digest?: unknown }).digest === 'string' &&
    /^(NEXT_REDIRECT|NEXT_NOT_FOUND|NEXT_HTTP_ERROR_FALLBACK)/.test(
      (error as { digest: string }).digest,
    )
  );
}
