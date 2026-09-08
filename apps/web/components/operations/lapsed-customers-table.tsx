import Link from 'next/link';

import { WhatsappButton } from '@/components/operations/whatsapp-button';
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
import { formatDate, formatNumber, formatRelative, initials } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { LapsedCustomerRow } from '@/types/api';

/* Cliente, dias sem comprar and the WhatsApp button always show — they are the
 * screen. The money columns come back as the scroll wrapper earns the room. */
const PHONE_COLUMN = 'hidden @min-[900px]/table:table-cell';
const ORDERS_COLUMN = 'hidden @min-[700px]/table:table-cell';
const AOV_COLUMN = 'hidden @min-[1080px]/table:table-cell';
const LAST_ORDER_COLUMN = 'hidden @min-[800px]/table:table-cell';

interface LapsedCustomersTableProps {
  rows: LapsedCustomerRow[];
  storeName: string;
}

export function LapsedCustomersTable({ rows, storeName }: LapsedCustomersTableProps) {
  return (
    <Table>
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead className="pr-3 pl-4">Cliente</TableHead>
          <TableHead className={cn('px-3', PHONE_COLUMN)}>Telefone</TableHead>
          <TableHead className={cn('px-3 text-right', ORDERS_COLUMN)}>Pedidos</TableHead>
          <TableHead className="px-3 text-right">Total gasto</TableHead>
          <TableHead className={cn('px-3 text-right', AOV_COLUMN)}>Ticket médio</TableHead>
          <TableHead className={cn('px-3', LAST_ORDER_COLUMN)}>Último pedido</TableHead>
          <TableHead className="px-3 text-right">Dias sem comprar</TableHead>
          <TableHead className="pr-4 pl-3 text-right">Contato</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((customer) => (
          <TableRow key={customer.id}>
            <TableCell className="py-3 pr-3 pl-4">
              <div className="flex items-center gap-3">
                <Avatar>
                  <AvatarFallback>{initials(customer.name)}</AvatarFallback>
                </Avatar>
                <div className="max-w-56 min-w-0">
                  <Link
                    href={`/customers/${customer.id}`}
                    title={customer.name}
                    className="block truncate font-medium text-foreground underline-offset-4 hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
                  >
                    {customer.name}
                  </Link>
                  <span className="block truncate text-xs text-muted-foreground">
                    {customer.email ?? 'Sem e-mail'}
                  </span>
                </div>
              </div>
            </TableCell>

            <TableCell className={cn('tabular px-3 py-3 text-muted-foreground', PHONE_COLUMN)}>
              {customer.phone ?? '—'}
            </TableCell>

            <TableCell
              className={cn('tabular px-3 py-3 text-right text-muted-foreground', ORDERS_COLUMN)}
            >
              {formatNumber(customer.ordersCount)}
            </TableCell>

            <TableCell className="px-3 py-3 text-right font-medium text-foreground">
              <Money value={customer.totalSpent} />
            </TableCell>

            <TableCell className={cn('px-3 py-3 text-right text-muted-foreground', AOV_COLUMN)}>
              <Money value={customer.averageOrderValue} />
            </TableCell>

            <TableCell className={cn('px-3 py-3 text-muted-foreground', LAST_ORDER_COLUMN)}>
              <span title={formatDate(customer.lastOrderAt)}>
                {formatRelative(customer.lastOrderAt)}
              </span>
            </TableCell>

            <TableCell className="px-3 py-3 text-right">
              <span className="tabular font-display text-lg leading-none text-foreground">
                {formatNumber(customer.daysSinceLastOrder)}
                <span className="ml-1 text-xs font-normal">d</span>
              </span>
            </TableCell>

            <TableCell className="py-3 pr-4 pl-3 text-right">
              <WhatsappButton
                phone={customer.phone}
                name={customer.name}
                storeName={storeName}
              />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
