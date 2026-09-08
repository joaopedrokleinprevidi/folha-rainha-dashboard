import Link from 'next/link';
import { Pencil } from 'lucide-react';

import {
  COMMISSION_BASIS_LABELS,
  COUPON_TYPE_LABELS,
  formatCouponValue,
  formatRate,
} from '@/components/partners/commission-labels';
import {
  CouponCommissionDialog,
  type PartnerOption,
} from '@/components/partners/coupon-commission-dialog';
import { Money } from '@/components/shared/money';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { formatDate, formatNumber } from '@/lib/format';
import type { CouponDto } from '@/types/api';

/**
 * Validity as the operator reads it. The dates come from the loja, so a coupon
 * with neither is simply open-ended there — not a missing value here.
 */
function validity(coupon: CouponDto): string {
  if (coupon.startsAt && coupon.endsAt) {
    return `${formatDate(coupon.startsAt)} – ${formatDate(coupon.endsAt)}`;
  }
  if (coupon.endsAt) return `Até ${formatDate(coupon.endsAt)}`;
  if (coupon.startsAt) return `A partir de ${formatDate(coupon.startsAt)}`;
  return 'Sem prazo';
}

/** What the loja reports as consumed, when it reports anything. */
function platformUses(coupon: CouponDto): string | null {
  if (coupon.platformUsedCount === null && coupon.maxUses === null) return null;
  const used = coupon.platformUsedCount ?? 0;
  return coupon.maxUses === null
    ? `${formatNumber(used)} na loja`
    : `${formatNumber(used)}/${formatNumber(coupon.maxUses)} na loja`;
}

export function CouponsTable({
  coupons,
  partners,
}: {
  coupons: CouponDto[];
  partners: PartnerOption[];
}) {
  return (
    <Table>
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead>Código</TableHead>
          <TableHead>Desconto</TableHead>
          <TableHead>Parceiro</TableHead>
          <TableHead>Base da comissão</TableHead>
          <TableHead className="text-right">Comissão</TableHead>
          <TableHead className="text-right">Usos</TableHead>
          <TableHead className="text-right">Receita gerada</TableHead>
          <TableHead className="text-right">Desconto dado</TableHead>
          <TableHead className="text-right">Comissão acumulada</TableHead>
          <TableHead>Validade</TableHead>
          <TableHead className="text-right">Editar</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {coupons.map((coupon) => {
          const uses = platformUses(coupon);

          return (
            <TableRow key={coupon.id}>
              <TableCell>
                <div className="flex items-center gap-2">
                  <Badge variant="secondary" className="font-mono">
                    {coupon.code}
                  </Badge>
                  {coupon.isValid ? null : <Badge variant="outline">Inativo</Badge>}
                </div>
              </TableCell>

              <TableCell className="tabular text-foreground">
                {formatCouponValue(coupon.type, coupon.value)}
                <span className="ml-1.5 text-xs text-muted-foreground">
                  {COUPON_TYPE_LABELS[coupon.type]}
                </span>
              </TableCell>

              <TableCell className="max-w-56">
                {coupon.partnerId && coupon.partnerName ? (
                  <Link
                    href={`/partners/${coupon.partnerId}`}
                    className="block truncate rounded-sm text-foreground outline-none hover:text-primary focus-visible:ring-[3px] focus-visible:ring-ring/50"
                  >
                    {coupon.partnerName}
                  </Link>
                ) : (
                  <span className="text-xs text-muted-foreground">Sem parceiro</span>
                )}
              </TableCell>

              <TableCell className="text-muted-foreground">
                {coupon.partnerId ? COMMISSION_BASIS_LABELS[coupon.commissionBasis] : '—'}
              </TableCell>

              <TableCell className="tabular text-right font-medium text-foreground">
                {formatRate(coupon.commissionPercent)}
              </TableCell>

              <TableCell className="text-right">
                <span className="tabular text-foreground">
                  {formatNumber(coupon.ordersCount)}
                </span>
                {uses ? (
                  <span className="tabular block text-xs text-muted-foreground">{uses}</span>
                ) : null}
              </TableCell>

              <TableCell className="text-right font-medium text-foreground">
                <Money value={coupon.revenueGenerated} />
              </TableCell>
              <TableCell className="text-right text-muted-foreground">
                <Money value={coupon.discountGiven} />
              </TableCell>
              <TableCell className="text-right font-medium text-foreground">
                <Money value={coupon.commissionAccrued} />
              </TableCell>

              <TableCell className="tabular text-muted-foreground">{validity(coupon)}</TableCell>

              <TableCell className="text-right">
                <CouponCommissionDialog
                  coupon={coupon}
                  partners={partners}
                  trigger={
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-8"
                      aria-label={`Editar comissão do cupom ${coupon.code}`}
                    >
                      <Pencil aria-hidden />
                    </Button>
                  }
                />
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
