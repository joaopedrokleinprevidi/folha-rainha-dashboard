import Link from 'next/link';
import { Ticket } from 'lucide-react';

import {
  COMMISSION_BASIS_LABELS,
  formatCouponValue,
  formatRate,
} from '@/components/partners/commission-labels';
import { EmptyState } from '@/components/shared/empty-state';
import { Money } from '@/components/shared/money';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { formatNumber } from '@/lib/format';
import type { CouponDto } from '@/types/api';

/**
 * The coupons that pay this partner. Read-only on purpose: a coupon belongs to
 * the loja and is edited where every coupon is edited, so the card sends the
 * operator to /partners/cupons instead of growing a second editor.
 */
export function PartnerCouponsCard({
  coupons,
  partnerId,
}: {
  coupons: CouponDto[];
  partnerId: string;
}) {
  return (
    <Card>
      <CardHeader className="border-b">
        <CardTitle>Cupons vinculados</CardTitle>
        <CardDescription>
          O cupom é criado e validado na loja; o parceiro e a comissão são definidos aqui.
        </CardDescription>
        {coupons.length > 0 ? (
          <CardAction>
            <Button asChild variant="outline" size="sm">
              <Link href={`/partners/coupons?partnerId=${encodeURIComponent(partnerId)}`}>
                Gerenciar
              </Link>
            </Button>
          </CardAction>
        ) : null}
      </CardHeader>

      <CardContent>
        {coupons.length === 0 ? (
          <EmptyState
            className="border-0 py-8"
            icon={<Ticket />}
            title="Nenhum cupom vinculado"
            description="Sem cupom, nada é atribuído a este parceiro. Vincule um na aba Cupons."
            action={
              <Button asChild variant="outline" size="sm">
                <Link href="/partners/coupons">Ver cupons</Link>
              </Button>
            }
          />
        ) : (
          <ul className="divide-y">
            {coupons.map((coupon) => (
              <li
                key={coupon.id}
                className="grid gap-3 py-4 first:pt-0 last:pb-0 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center"
              >
                <div className="min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="secondary" className="font-mono">
                      {coupon.code}
                    </Badge>
                    <span className="tabular text-sm text-foreground">
                      {formatCouponValue(coupon.type, coupon.value)} de desconto
                    </span>
                    {coupon.isValid ? null : <Badge variant="outline">Inativo na loja</Badge>}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {COMMISSION_BASIS_LABELS[coupon.commissionBasis]} ·{' '}
                    <span className="tabular">{formatRate(coupon.commissionPercent)}</span> ·{' '}
                    {formatNumber(coupon.ordersCount)}{' '}
                    {coupon.ordersCount === 1 ? 'pedido' : 'pedidos'}
                  </p>
                </div>

                <div className="text-left sm:text-right">
                  <p className="text-xs text-muted-foreground">Comissão acumulada</p>
                  <Money
                    value={coupon.commissionAccrued}
                    className="font-display text-lg text-foreground"
                  />
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
