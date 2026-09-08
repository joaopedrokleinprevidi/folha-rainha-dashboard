import type { Metadata } from 'next';
import Link from 'next/link';
import { Plus, TriangleAlert, Users } from 'lucide-react';

import { PartnerActiveFilter } from '@/components/partners/partner-active-filter';
import { PartnerFormDialog } from '@/components/partners/partner-form-dialog';
import { PartnerNav } from '@/components/partners/partner-nav';
import { PartnersTable } from '@/components/partners/partners-table';
import { TablePagination, TableShell, TableToolbar } from '@/components/shared/data-table-shell';
import { EmptyState } from '@/components/shared/empty-state';
import { PageHeader } from '@/components/shared/page-header';
import { SearchInput } from '@/components/shared/search-input';
import { Button } from '@/components/ui/button';
import { ApiRequestError, apiFetch, buildQuery } from '@/lib/api';
import { formatNumber } from '@/lib/format';
import type { Paginated, PartnerListItem } from '@/types/api';

export const metadata: Metadata = {
  title: 'Parceiros',
  description:
    'Quem divulga a loja, quanto cada cupom rendeu e quanto ainda há para pagar de comissão.',
};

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

/** Anything but the two booleans the API understands is simply no filter. */
function readActive(params: SearchParams): string | undefined {
  const value = readParam(params, 'active');
  return value === 'true' || value === 'false' ? value : undefined;
}

export default async function PartnersPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;
  const search = readParam(params, 'search');
  const active = readActive(params);

  const query = buildQuery({ page: readPage(params), search, active });

  let data: Paginated<PartnerListItem> | null = null;
  let errorMessage: string | null = null;

  try {
    data = await apiFetch<Paginated<PartnerListItem>>(`/partners${query}`);
  } catch (error) {
    // A redirect to /login is not an ApiRequestError — let it through.
    if (!(error instanceof ApiRequestError)) throw error;
    errorMessage = error.body?.message ?? 'Não foi possível carregar os parceiros.';
  }

  const newPartnerButton = (
    <Button>
      <Plus aria-hidden />
      Novo parceiro
    </Button>
  );

  return (
    <div>
      <PageHeader
        title="Parceiros"
        description={
          data
            ? `${formatNumber(data.total)} ${data.total === 1 ? 'parceiro cadastrado' : 'parceiros cadastrados'}. Cada cupom vinculado gera comissão automaticamente.`
            : 'Quem divulga a loja, o que cada um vendeu e o que a loja ainda deve.'
        }
      >
        <PartnerFormDialog trigger={newPartnerButton} />
      </PageHeader>

      <PartnerNav className="mb-6" />

      <TableShell>
        <TableToolbar>
          <SearchInput placeholder="Buscar por nome, @ ou e-mail" />
          <PartnerActiveFilter />
        </TableToolbar>

        {errorMessage ? (
          <EmptyState
            className="border-0"
            icon={<TriangleAlert />}
            title="Não foi possível carregar os parceiros"
            description={errorMessage}
            action={
              <Button asChild variant="outline">
                <Link href="/partners">Tentar novamente</Link>
              </Button>
            }
          />
        ) : data && data.items.length > 0 ? (
          <>
            <PartnersTable partners={data.items} />
            <TablePagination
              page={data.page}
              totalPages={data.totalPages}
              total={data.total}
              perPage={data.perPage}
            />
          </>
        ) : search || active ? (
          <EmptyState
            className="border-0"
            icon={<Users />}
            title="Nenhum parceiro encontrado"
            description={
              search
                ? `Nenhum parceiro corresponde a "${search}".`
                : 'Nenhum parceiro nesta situação.'
            }
            action={
              <Button asChild variant="outline">
                <Link href="/partners">Limpar filtros</Link>
              </Button>
            }
          />
        ) : (
          <EmptyState
            className="border-0"
            icon={<Users />}
            title="Nenhum parceiro ainda"
            description="Cadastre quem divulga a loja e vincule o cupom dele na aba Cupons — a comissão de cada venda passa a ser calculada sozinha."
            action={<PartnerFormDialog trigger={newPartnerButton} />}
          />
        )}
      </TableShell>
    </div>
  );
}
