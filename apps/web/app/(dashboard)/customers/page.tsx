import type { Metadata } from 'next';
import Link from 'next/link';
import { TriangleAlert, Users } from 'lucide-react';

import {
  DEFAULT_CUSTOMER_SORT,
  isCustomerSort,
} from '@/components/customers/customer-filter-options';
import { CustomerSortSelect } from '@/components/customers/customer-sort-select';
import { CustomersTable } from '@/components/customers/customers-table';
import { TablePagination, TableShell, TableToolbar } from '@/components/shared/data-table-shell';
import { EmptyState } from '@/components/shared/empty-state';
import { PageHeader } from '@/components/shared/page-header';
import { SearchInput } from '@/components/shared/search-input';
import { Button } from '@/components/ui/button';
import { ApiRequestError, apiFetch, buildQuery } from '@/lib/api';
import { formatNumber } from '@/lib/format';
import type { CustomerListItem, Paginated } from '@/types/api';

export const metadata: Metadata = {
  title: 'Clientes',
  description: 'Quem compra na loja, quanto já gastou e quando comprou pela última vez.',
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

export default async function CustomersPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;
  const search = readParam(params, 'search');
  const sortParam = readParam(params, 'sort');
  const sort = isCustomerSort(sortParam) ? sortParam : DEFAULT_CUSTOMER_SORT;

  const query = buildQuery({ page: readPage(params), search, sort });

  let data: Paginated<CustomerListItem> | null = null;
  let errorMessage: string | null = null;

  try {
    data = await apiFetch<Paginated<CustomerListItem>>(`/customers${query}`);
  } catch (error) {
    // A redirect to /login is not an ApiRequestError — let it through.
    if (!(error instanceof ApiRequestError)) throw error;
    errorMessage = error.body?.message ?? 'Não foi possível carregar os clientes.';
  }

  return (
    <div>
      <PageHeader
        title="Clientes"
        description={
          data
            ? `${formatNumber(data.total)} ${data.total === 1 ? 'cliente' : 'clientes'} com cadastro na loja.`
            : 'Quem compra na loja, quanto já gastou e quando comprou pela última vez.'
        }
      />

      <TableShell>
        <TableToolbar>
          <SearchInput placeholder="Buscar por nome, e-mail ou telefone" />
          <CustomerSortSelect />
        </TableToolbar>

        {errorMessage ? (
          <EmptyState
            className="border-0"
            icon={<TriangleAlert />}
            title="Não foi possível carregar os clientes"
            description={errorMessage}
            action={
              <Button asChild variant="outline">
                <Link href="/customers">Tentar novamente</Link>
              </Button>
            }
          />
        ) : data && data.items.length > 0 ? (
          <>
            <CustomersTable customers={data.items} />
            <TablePagination
              page={data.page}
              totalPages={data.totalPages}
              total={data.total}
              perPage={data.perPage}
            />
          </>
        ) : search ? (
          <EmptyState
            className="border-0"
            icon={<Users />}
            title="Nenhum cliente encontrado"
            description={`Nenhum cliente corresponde a "${search}".`}
            action={
              <Button asChild variant="outline">
                <Link href="/customers">Limpar busca</Link>
              </Button>
            }
          />
        ) : (
          <EmptyState
            className="border-0"
            icon={<Users />}
            title="Nenhum cliente ainda"
            description="Os clientes aparecem aqui conforme os pedidos da loja são sincronizados."
          />
        )}
      </TableShell>
    </div>
  );
}
