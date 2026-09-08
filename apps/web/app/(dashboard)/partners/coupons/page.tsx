import type { Metadata } from 'next';
import Link from 'next/link';
import { Info, Ticket, TriangleAlert } from 'lucide-react';

import {
  COMMISSION_BASES,
  COMMISSION_BASIS_HINTS,
  COMMISSION_BASIS_LABELS,
} from '@/components/partners/commission-labels';
import type { PartnerOption } from '@/components/partners/coupon-commission-dialog';
import { CouponFilters } from '@/components/partners/coupon-filters';
import { CouponsTable } from '@/components/partners/coupons-table';
import { PartnerNav } from '@/components/partners/partner-nav';
import { TablePagination, TableShell, TableToolbar } from '@/components/shared/data-table-shell';
import { EmptyState } from '@/components/shared/empty-state';
import { PageHeader } from '@/components/shared/page-header';
import { SearchInput } from '@/components/shared/search-input';
import { Button } from '@/components/ui/button';
import { ApiRequestError, apiFetch, buildQuery } from '@/lib/api';
import { formatNumber } from '@/lib/format';
import type { CouponDto, Paginated, PartnerListItem } from '@/types/api';

export const metadata: Metadata = {
  title: 'Cupons',
  description: 'Cupons sincronizados da loja, com o parceiro e a comissão que definimos aqui.',
};

/** Enough to hold every partner a store this size will ever have in one select. */
const PARTNER_OPTIONS_LIMIT = 100;

type SearchParams = Record<string, string | string[] | undefined>;

function readParam(params: SearchParams, key: string): string | undefined {
  const raw = params[key];
  const value = Array.isArray(raw) ? raw[0] : raw;
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

function readPage(params: SearchParams): number {
  const parsed = Number(readParam(params, 'page') ?? '1');
  return Number.isFinite(parsed) && parsed >= 1 ? Math.floor(parsed) : 1;
}

/** The options for the filter and for every row's dialog, fetched once. */
async function getPartnerOptions(): Promise<PartnerOption[]> {
  try {
    const page = await apiFetch<Paginated<PartnerListItem>>(
      `/partners${buildQuery({ perPage: PARTNER_OPTIONS_LIMIT })}`,
    );
    return page.items.map((partner) => ({ id: partner.id, name: partner.name }));
  } catch (error) {
    // A redirect to /login is not an ApiRequestError — let it through.
    if (!(error instanceof ApiRequestError)) throw error;
    // The coupon list is still worth showing; only the vinculação is unavailable.
    return [];
  }
}

interface CouponsResult {
  data: Paginated<CouponDto> | null;
  errorMessage: string | null;
}

async function getCoupons(query: string): Promise<CouponsResult> {
  try {
    return { data: await apiFetch<Paginated<CouponDto>>(`/coupons${query}`), errorMessage: null };
  } catch (error) {
    if (!(error instanceof ApiRequestError)) throw error;
    return {
      data: null,
      errorMessage: error.body?.message ?? 'Não foi possível carregar os cupons.',
    };
  }
}

export default async function CouponsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;
  const search = readParam(params, 'search');
  const partnerId = readParam(params, 'partnerId');
  const withCommission = readParam(params, 'withCommission') === 'true' ? 'true' : undefined;

  const query = buildQuery({ page: readPage(params), search, partnerId, withCommission });

  // Issued together — the coupon list and the partner options are independent.
  // Each helper turns its own API failure into a value rather than a rejection,
  // so a failing coupon list still renders with a working filter beside it.
  const [partners, coupons] = await Promise.all([getPartnerOptions(), getCoupons(query)]);
  const { data, errorMessage } = coupons;
  const filtered = Boolean(search || partnerId || withCommission);

  return (
    <div>
      <PageHeader
        title="Cupons"
        description={
          data
            ? `${formatNumber(data.total)} ${data.total === 1 ? 'cupom sincronizado' : 'cupons sincronizados'} da loja.`
            : 'Cupons sincronizados da loja, com o parceiro e a comissão que definimos aqui.'
        }
      />

      <PartnerNav className="mb-6" />

      <div className="mb-6 flex flex-col gap-3 rounded-xl border border-dashed bg-muted/30 px-4 py-4 sm:flex-row sm:gap-4">
        <Info className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
        <div className="min-w-0 space-y-3 text-sm">
          <p className="text-muted-foreground">
            O cupom é criado, alterado e desativado{' '}
            <strong className="font-medium text-foreground">na plataforma da loja</strong> — código,
            desconto e validade chegam aqui pela sincronização e são somente leitura. O que é nosso
            é o vínculo com o parceiro e a comissão.
          </p>
          <div className="space-y-1.5">
            <p className="text-xs font-medium tracking-wide text-foreground uppercase">
              As três bases de comissão
            </p>
            <dl className="space-y-1.5">
              {COMMISSION_BASES.map((basis) => (
                <div key={basis} className="flex flex-col gap-x-2 sm:flex-row">
                  <dt className="shrink-0 font-medium text-foreground">
                    {COMMISSION_BASIS_LABELS[basis]}:
                  </dt>
                  <dd className="min-w-0 text-muted-foreground">{COMMISSION_BASIS_HINTS[basis]}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      </div>

      <TableShell>
        <TableToolbar>
          <SearchInput placeholder="Buscar por código do cupom" />
          <CouponFilters partners={partners} />
        </TableToolbar>

        {errorMessage ? (
          <EmptyState
            className="border-0"
            icon={<TriangleAlert />}
            title="Não foi possível carregar os cupons"
            description={errorMessage}
            action={
              <Button asChild variant="outline">
                <Link href="/partners/coupons">Tentar novamente</Link>
              </Button>
            }
          />
        ) : data && data.items.length > 0 ? (
          <>
            <CouponsTable coupons={data.items} partners={partners} />
            <TablePagination
              page={data.page}
              totalPages={data.totalPages}
              total={data.total}
              perPage={data.perPage}
            />
          </>
        ) : filtered ? (
          <EmptyState
            className="border-0"
            icon={<Ticket />}
            title="Nenhum cupom encontrado"
            description={
              search
                ? `Nenhum cupom corresponde a "${search}".`
                : 'Nenhum cupom atende a esses filtros.'
            }
            action={
              <Button asChild variant="outline">
                <Link href="/partners/coupons">Limpar filtros</Link>
              </Button>
            }
          />
        ) : (
          <EmptyState
            className="border-0"
            icon={<Ticket />}
            title="Nenhum cupom sincronizado"
            description="Os cupons aparecem aqui depois que a loja for conectada e sincronizada. Crie o cupom na plataforma da loja; o vínculo com o parceiro é feito nesta tela."
            action={
              <Button asChild variant="outline">
                <Link href="/settings/integrations">Ver integração</Link>
              </Button>
            }
          />
        )}
      </TableShell>
    </div>
  );
}
