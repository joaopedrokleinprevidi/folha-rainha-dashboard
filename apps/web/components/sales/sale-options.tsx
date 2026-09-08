import {
  Coins,
  Globe,
  HandCoins,
  Instagram,
  MessageCircle,
  Percent,
  Receipt,
  ShoppingBasket,
  Store,
  Tag,
  type LucideIcon,
} from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import type {
  AdjustmentKind,
  FulfillmentStatus,
  OrderChannel,
  PaymentMethodKind,
  PaymentStatus,
} from '@/types/api';

/**
 * The vocabulary of a lançamento, written once.
 *
 * Every list of literals below mirrors a union in `@/types/api`, which the API
 * pins to Prisma with `satisfies` — so the two ends cannot drift apart without
 * one of the two builds failing. Keeping the labels here (rather than beside
 * each select) is what stops "Presencial" from becoming "Loja física" on the
 * next screen someone writes.
 *
 * Nothing here names a platform: an Instagram sale and a WhatsApp sale are ours
 * regardless of what the storefront runs on.
 */

// --- Channels --------------------------------------------------------------

export const ORDER_CHANNEL_VALUES = [
  'INSTAGRAM',
  'WHATSAPP',
  'IN_PERSON',
  'MARKETPLACE',
  'ONLINE_STORE',
  'OTHER',
] as const satisfies readonly OrderChannel[];

export const ORDER_CHANNEL_LABELS: Record<OrderChannel, string> = {
  ONLINE_STORE: 'Loja online',
  INSTAGRAM: 'Instagram',
  WHATSAPP: 'WhatsApp',
  IN_PERSON: 'Presencial',
  MARKETPLACE: 'Marketplace',
  OTHER: 'Outro canal',
};

const ORDER_CHANNEL_ICONS: Record<OrderChannel, LucideIcon> = {
  ONLINE_STORE: Globe,
  INSTAGRAM: Instagram,
  WHATSAPP: MessageCircle,
  IN_PERSON: Store,
  MARKETPLACE: ShoppingBasket,
  OTHER: Tag,
};

export function isOrderChannel(value: string | undefined): value is OrderChannel {
  return value !== undefined && Object.hasOwn(ORDER_CHANNEL_LABELS, value);
}

/**
 * The channel of a sale, always with its icon.
 *
 * A synced order carries no channel at all — no storefront reports one — so a
 * null reads as "loja online" only on the sales screen, where every row is one
 * we typed in ourselves. Here it stays honest and says nothing.
 */
export function ChannelBadge({
  channel,
  className,
}: {
  channel: OrderChannel | null;
  className?: string;
}) {
  if (!channel) {
    return (
      <Badge variant="outline" className={cn(className)}>
        Sem canal
      </Badge>
    );
  }

  const Icon = ORDER_CHANNEL_ICONS[channel];

  return (
    <Badge variant="secondary" className={cn('gap-1.5', className)}>
      <Icon aria-hidden />
      {ORDER_CHANNEL_LABELS[channel]}
    </Badge>
  );
}

/**
 * The icon on its own, for the select trigger inside the entry form.
 *
 * A component rather than a `channelIcon(channel)` helper on purpose: a
 * function that returns a component reads as creating one on every render, and
 * React would then remount it whenever the channel changes.
 */
export function ChannelIcon({
  channel,
  className,
}: {
  channel: OrderChannel;
  className?: string;
}) {
  const Icon = ORDER_CHANNEL_ICONS[channel];
  return <Icon className={className} aria-hidden />;
}

// --- Payment methods -------------------------------------------------------

export const PAYMENT_METHOD_VALUES = [
  'PIX',
  'CREDIT_CARD',
  'DEBIT_CARD',
  'CASH',
  'BANK_TRANSFER',
  'BOLETO',
  'WALLET',
  'OTHER',
] as const satisfies readonly PaymentMethodKind[];

export const PAYMENT_METHOD_LABELS: Record<PaymentMethodKind, string> = {
  PIX: 'Pix',
  CREDIT_CARD: 'Cartão de crédito',
  DEBIT_CARD: 'Cartão de débito',
  BOLETO: 'Boleto',
  WALLET: 'Carteira digital',
  BANK_TRANSFER: 'Transferência',
  CASH: 'Dinheiro',
  OTHER: 'Outro',
};

/** The same eight, short enough to sit in a table cell beside a badge. */
const PAYMENT_METHOD_SHORT: Record<PaymentMethodKind, string> = {
  PIX: 'Pix',
  CREDIT_CARD: 'Crédito',
  DEBIT_CARD: 'Débito',
  BOLETO: 'Boleto',
  WALLET: 'Carteira',
  BANK_TRANSFER: 'Transferência',
  CASH: 'Dinheiro',
  OTHER: 'Outro',
};

/** Only a card carries a brand… */
export function usesCardBrand(method: PaymentMethodKind): boolean {
  return method === 'CREDIT_CARD' || method === 'DEBIT_CARD';
}

/** …and only a credit card is ever split into instalments. */
export function usesInstallments(method: PaymentMethodKind): boolean {
  return method === 'CREDIT_CARD';
}

/** "Crédito · Visa · 3x" — what the fee rules will actually be matched on. */
export function describePaymentMethod(
  method: PaymentMethodKind | null,
  cardBrand: string | null,
  installments: number | null,
): string {
  if (!method) return '—';

  const parts = [PAYMENT_METHOD_SHORT[method]];
  if (usesCardBrand(method) && cardBrand) parts.push(cardBrand);
  if (usesInstallments(method) && installments && installments > 1) {
    parts.push(`${installments}x`);
  }
  return parts.join(' · ');
}

// --- Statuses a hand-typed sale can sensibly carry --------------------------
//
// The unions have nine payment states and nine fulfillment states, but most of
// them only ever arrive from a platform. ABANDONED and UNKNOWN describe a cart
// nobody finished and a value we failed to read — neither is something an
// operator would choose on purpose, so offering them would only invite a
// mistake. Filtering on the sales list still uses the full label maps.

export const MANUAL_PAYMENT_STATUSES = [
  'PAID',
  'PENDING',
  'AUTHORIZED',
  'PARTIALLY_PAID',
  'PARTIALLY_REFUNDED',
  'REFUNDED',
  'VOIDED',
] as const satisfies readonly PaymentStatus[];

export const MANUAL_FULFILLMENT_STATUSES = [
  'DELIVERED',
  'SHIPPED',
  'PACKED',
  'UNPACKED',
] as const satisfies readonly FulfillmentStatus[];

// --- Adjustments -----------------------------------------------------------

export const ADJUSTMENT_KIND_VALUES = [
  'EXTRA_COST',
  'EXTRA_FEE',
  'EXTRA_DISCOUNT',
  'EXTRA_INCOME',
] as const satisfies readonly AdjustmentKind[];

export const ADJUSTMENT_KIND_LABELS: Record<AdjustmentKind, string> = {
  EXTRA_COST: 'Custo extra',
  EXTRA_FEE: 'Taxa extra',
  EXTRA_DISCOUNT: 'Desconto extra',
  EXTRA_INCOME: 'Receita extra',
};

export const ADJUSTMENT_KIND_HINTS: Record<AdjustmentKind, string> = {
  EXTRA_COST: 'Dinheiro que saiu para dar conta desta venda: uma peça refeita, um envio pago duas vezes, uma embalagem especial.',
  EXTRA_FEE: 'Uma cobrança que as regras de taxa não preveem: tarifa avulsa, estorno, custo de plataforma cobrado à parte.',
  EXTRA_DISCOUNT: 'Um abatimento combinado depois que a venda já estava fechada.',
  EXTRA_INCOME: 'Dinheiro que entrou a mais nesta venda e não está no total do pedido.',
};

const ADJUSTMENT_KIND_ICONS: Record<AdjustmentKind, LucideIcon> = {
  EXTRA_COST: Coins,
  EXTRA_FEE: Receipt,
  EXTRA_DISCOUNT: Percent,
  EXTRA_INCOME: HandCoins,
};

export function isAdjustmentKind(value: string | undefined): value is AdjustmentKind {
  return value !== undefined && Object.hasOwn(ADJUSTMENT_KIND_LABELS, value);
}

/**
 * Three of the four kinds take money away and one gives it back. The colour
 * follows that split rather than the kind itself, so the badge and the amount
 * beside it can never disagree.
 */
export function AdjustmentKindBadge({
  kind,
  className,
}: {
  kind: AdjustmentKind;
  className?: string;
}) {
  const Icon = ADJUSTMENT_KIND_ICONS[kind];

  return (
    <Badge
      variant={kind === 'EXTRA_INCOME' ? 'success' : 'outline'}
      className={cn('gap-1.5', className)}
    >
      <Icon aria-hidden />
      {ADJUSTMENT_KIND_LABELS[kind]}
    </Badge>
  );
}
