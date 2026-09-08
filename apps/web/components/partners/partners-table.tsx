import Link from 'next/link';

import { Money } from '@/components/shared/money';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { formatNumber, initials } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { PartnerListItem } from '@/types/api';

/** Beyond this the codes wrap into a wall; the rest is on the partner's page. */
const MAX_CODES = 3;

/**
 * One row per parceiro, with the two numbers the owner actually acts on:
 * o que ainda deve e o que já pagou. As on /orders and /clientes, the name owns
 * the link and stretches over the row, so there is one tab stop per partner.
 */
/** Renders a social handle with exactly one leading @, wherever it came from. */
function formatHandle(handle: string): string {
  return `@${handle.replace(/^@+/, '')}`;
}

export function PartnersTable({ partners }: { partners: PartnerListItem[] }) {
  return (
    <Table>
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead>Parceiro</TableHead>
          <TableHead>Cupons</TableHead>
          <TableHead className="text-right">Pedidos</TableHead>
          <TableHead className="text-right">Receita gerada</TableHead>
          <TableHead className="text-right">Comissão pendente</TableHead>
          <TableHead className="text-right">Comissão paga</TableHead>
          <TableHead>Situação</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {partners.map((partner) => {
          const codes = partner.couponCodes.slice(0, MAX_CODES);
          const hidden = partner.couponCodes.length - codes.length;

          return (
            <TableRow key={partner.id} className="relative has-[a:focus-visible]:bg-muted/60">
              <TableCell className="max-w-72">
                <div className="flex items-center gap-3">
                  <Avatar>
                    <AvatarFallback>{initials(partner.name)}</AvatarFallback>
                  </Avatar>
                  <div className="min-w-0">
                    {/* The anchor stays inline and the wrapper truncates, so
                        nothing clips the row-wide hit area. */}
                    <div className="truncate">
                      <Link
                        href={`/partners/${partner.id}`}
                        className={cn(
                          'font-medium outline-none after:absolute after:inset-0 hover:text-primary',
                          partner.isActive ? 'text-foreground' : 'text-muted-foreground',
                        )}
                      >
                        {partner.name}
                      </Link>
                    </div>
                    <div className="truncate text-xs text-muted-foreground">
                      {partner.handle ? formatHandle(partner.handle) : (partner.email ?? 'Sem contato')}
                    </div>
                  </div>
                </div>
              </TableCell>

              <TableCell>
                {codes.length > 0 ? (
                  <div className="flex flex-wrap items-center gap-1">
                    {codes.map((code) => (
                      <Badge key={code} variant="secondary" className="font-mono">
                        {code}
                      </Badge>
                    ))}
                    {hidden > 0 ? (
                      <span className="tabular text-xs text-muted-foreground">+{hidden}</span>
                    ) : null}
                  </div>
                ) : (
                  <span className="text-xs text-muted-foreground">Sem cupom vinculado</span>
                )}
              </TableCell>

              <TableCell className="tabular text-right text-muted-foreground">
                {formatNumber(partner.ordersCount)}
              </TableCell>
              <TableCell className="text-right font-medium text-foreground">
                <Money value={partner.revenueGenerated} />
              </TableCell>
              <TableCell className="text-right">
                <Money
                  value={partner.commissionPending}
                  className={cn(
                    'font-medium',
                    // Same pairing the warning badge uses: the light token is a
                    // dark brown, so dark mode needs the bright one instead.
                    partner.commissionPending > 0
                      ? 'text-warning-foreground dark:text-warning'
                      : 'text-muted-foreground',
                  )}
                />
              </TableCell>
              <TableCell className="text-right text-muted-foreground">
                <Money value={partner.commissionPaid} />
              </TableCell>
              <TableCell>
                <Badge variant={partner.isActive ? 'success' : 'outline'}>
                  {partner.isActive ? 'Ativo' : 'Inativo'}
                </Badge>
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
