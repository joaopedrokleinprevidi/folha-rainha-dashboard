import type { ReactNode } from 'react';
import Link from 'next/link';
import { CreditCard, Truck, User } from 'lucide-react';

import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { formatDateTime, initials } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { OrderDetail } from '@/types/api';

/** The three read-only cards that sit beside the items of an order. */

export function OrderCustomerCard({ order }: { order: OrderDetail }) {
  const named = order.customerName ?? order.contactName;
  const name = named ?? 'Cliente não identificado';

  return (
    <SectionCard title="Cliente" icon={<User />}>
      <div className="flex items-center gap-3">
        <Avatar className="size-9">
          <AvatarFallback>{named ? initials(named) : '—'}</AvatarFallback>
        </Avatar>
        <div className="min-w-0">
          {order.customerId ? (
            <Link
              href={`/customers/${order.customerId}`}
              className="block truncate text-sm font-medium text-foreground underline-offset-4 hover:text-primary hover:underline"
            >
              {name}
            </Link>
          ) : (
            <p className="truncate text-sm font-medium text-foreground">{name}</p>
          )}
          <p className="truncate text-xs text-muted-foreground">
            {order.customerId ? 'Cadastro na loja' : 'Sem cadastro vinculado'}
          </p>
        </div>
      </div>

      <dl className="mt-4 space-y-3">
        <DetailRow label="E-mail" value={order.contactEmail} wrap />
        <DetailRow label="Telefone" value={order.contactPhone} />
      </dl>
    </SectionCard>
  );
}

export function OrderPaymentCard({ order }: { order: OrderDetail }) {
  return (
    <SectionCard title="Pagamento" icon={<CreditCard />}>
      <dl className="space-y-3">
        <DetailRow label="Gateway" value={order.gateway} />
        <DetailRow label="Método" value={order.paymentMethod} />
        {order.paidAt ? <DetailRow label="Pago em" value={formatDateTime(order.paidAt)} /> : null}
      </dl>
    </SectionCard>
  );
}

export function OrderShippingCard({ order }: { order: OrderDetail }) {
  const location =
    order.shippingCity && order.shippingState
      ? `${order.shippingCity}/${order.shippingState}`
      : (order.shippingCity ?? order.shippingState);

  return (
    <SectionCard title="Envio" icon={<Truck />}>
      <dl className="space-y-3">
        <DetailRow label="Método" value={order.shippingMethod} />
        <DetailRow label="Cidade/UF" value={location} />
        <DetailRow label="CEP" value={order.shippingZip} />
        {order.trackingNumber ? (
          <DetailRow label="Rastreio" value={order.trackingNumber} mono />
        ) : null}
      </dl>
    </SectionCard>
  );
}

function SectionCard({
  title,
  icon,
  children,
}: {
  title: string;
  icon: ReactNode;
  children: ReactNode;
}) {
  return (
    <Card className="gap-4 py-5">
      <CardHeader className="px-5">
        <CardTitle className="flex items-center gap-2 text-sm">
          <span className="text-muted-foreground [&_svg]:size-4">{icon}</span>
          {title}
        </CardTitle>
      </CardHeader>
      <CardContent className="px-5">{children}</CardContent>
    </Card>
  );
}

function DetailRow({
  label,
  value,
  mono = false,
  wrap = false,
}: {
  label: string;
  value: string | null | undefined;
  mono?: boolean;
  wrap?: boolean;
}) {
  const filled = value !== null && value !== undefined && value.trim() !== '';

  return (
    <div className="flex items-baseline justify-between gap-4">
      <dt className="shrink-0 text-xs text-muted-foreground">{label}</dt>
      <dd
        className={cn(
          'min-w-0 text-right text-sm',
          mono && 'font-mono text-xs',
          wrap ? 'break-all' : 'truncate',
          filled ? 'text-foreground' : 'text-muted-foreground',
        )}
      >
        {filled ? value : '—'}
      </dd>
    </div>
  );
}
