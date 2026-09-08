import Link from 'next/link';

import { Money } from '@/components/shared/money';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { formatNumber, formatRelative, initials } from '@/lib/format';
import type { CustomerListItem } from '@/types/api';

/**
 * The customer row. As on /orders, the name owns the link and stretches over
 * the row, so there is exactly one tab stop per customer.
 */
export function CustomersTable({ customers }: { customers: CustomerListItem[] }) {
  return (
    <Table>
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead>Cliente</TableHead>
          <TableHead>Telefone</TableHead>
          <TableHead>Cidade/UF</TableHead>
          <TableHead className="text-right">Pedidos</TableHead>
          <TableHead className="text-right">Total gasto</TableHead>
          <TableHead className="text-right">Ticket médio</TableHead>
          <TableHead>Último pedido</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {customers.map((customer) => {
          const location =
            customer.city && customer.state
              ? `${customer.city}/${customer.state}`
              : (customer.city ?? customer.state);

          return (
            <TableRow key={customer.id} className="relative has-[a:focus-visible]:bg-muted/60">
              <TableCell className="max-w-[18rem]">
                <div className="flex items-center gap-3">
                  <Avatar>
                    <AvatarFallback>{initials(customer.name)}</AvatarFallback>
                  </Avatar>
                  <div className="min-w-0">
                    {/* The anchor stays inline and the wrapper does the
                        truncating, so nothing clips the row-wide hit area. */}
                    <div className="truncate">
                      <Link
                        href={`/customers/${customer.id}`}
                        className="font-medium text-foreground outline-none after:absolute after:inset-0 hover:text-primary"
                      >
                        {customer.name}
                      </Link>
                    </div>
                    <div className="truncate text-xs text-muted-foreground">
                      {customer.email ?? 'Sem e-mail'}
                    </div>
                  </div>
                </div>
              </TableCell>
              <TableCell className="tabular text-muted-foreground">
                {customer.phone ?? '—'}
              </TableCell>
              <TableCell className="text-muted-foreground">{location ?? '—'}</TableCell>
              <TableCell className="tabular text-right text-muted-foreground">
                {formatNumber(customer.ordersCount)}
              </TableCell>
              <TableCell className="text-right font-medium text-foreground">
                <Money value={customer.totalSpent} />
              </TableCell>
              <TableCell className="text-right text-muted-foreground">
                <Money value={customer.averageOrderValue} />
              </TableCell>
              <TableCell className="text-muted-foreground">
                {formatRelative(customer.lastOrderAt)}
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
