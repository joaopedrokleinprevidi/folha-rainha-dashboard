import { Badge, type badgeVariants } from '@/components/ui/badge';
import type { VariantProps } from 'class-variance-authority';
import type {
  FulfillmentStatus,
  OrderStatus,
  PaymentStatus,
  ProductStatus,
  StockLevel,
} from '@/types/api';
import { cn } from '@/lib/utils';

type BadgeVariant = NonNullable<VariantProps<typeof badgeVariants>['variant']>;

/**
 * One source of truth for how every enum is spelled in Portuguese and coloured.
 * Filter dropdowns import the label maps so a status never reads two ways.
 */
export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  OPEN: 'Aberto',
  CLOSED: 'Concluído',
  CANCELLED: 'Cancelado',
};

const ORDER_STATUS_VARIANTS: Record<OrderStatus, BadgeVariant> = {
  OPEN: 'secondary',
  CLOSED: 'success',
  CANCELLED: 'destructive',
};

export const PAYMENT_STATUS_LABELS: Record<PaymentStatus, string> = {
  PENDING: 'Pagamento pendente',
  AUTHORIZED: 'Autorizado',
  PAID: 'Pago',
  PARTIALLY_PAID: 'Parcialmente pago',
  PARTIALLY_REFUNDED: 'Parcialmente reembolsado',
  REFUNDED: 'Reembolsado',
  VOIDED: 'Anulado',
  ABANDONED: 'Abandonado',
  UNKNOWN: 'Desconhecido',
};

const PAYMENT_STATUS_VARIANTS: Record<PaymentStatus, BadgeVariant> = {
  PENDING: 'warning',
  AUTHORIZED: 'secondary',
  PAID: 'success',
  PARTIALLY_PAID: 'warning',
  PARTIALLY_REFUNDED: 'warning',
  REFUNDED: 'destructive',
  VOIDED: 'destructive',
  ABANDONED: 'outline',
  UNKNOWN: 'outline',
};

export const FULFILLMENT_STATUS_LABELS: Record<FulfillmentStatus, string> = {
  UNPACKED: 'Não embalado',
  PARTIALLY_PACKED: 'Parcialmente embalado',
  PACKED: 'Embalado',
  UNSHIPPED: 'Não enviado',
  PARTIALLY_FULFILLED: 'Parcialmente atendido',
  FULFILLED: 'Atendido',
  SHIPPED: 'Enviado',
  DELIVERED: 'Entregue',
  UNKNOWN: 'Desconhecido',
};

const FULFILLMENT_STATUS_VARIANTS: Record<FulfillmentStatus, BadgeVariant> = {
  UNPACKED: 'outline',
  PARTIALLY_PACKED: 'warning',
  PACKED: 'secondary',
  UNSHIPPED: 'outline',
  PARTIALLY_FULFILLED: 'warning',
  FULFILLED: 'secondary',
  SHIPPED: 'default',
  DELIVERED: 'success',
  UNKNOWN: 'outline',
};

export const STOCK_LEVEL_LABELS: Record<StockLevel, string> = {
  OUT_OF_STOCK: 'Sem estoque',
  LOW_STOCK: 'Estoque baixo',
  IN_STOCK: 'Em estoque',
  UNTRACKED: 'Sem controle',
};

const STOCK_LEVEL_VARIANTS: Record<StockLevel, BadgeVariant> = {
  OUT_OF_STOCK: 'destructive',
  LOW_STOCK: 'warning',
  IN_STOCK: 'success',
  UNTRACKED: 'outline',
};

export const PRODUCT_STATUS_LABELS: Record<ProductStatus, string> = {
  ACTIVE: 'Ativo',
  DRAFT: 'Rascunho',
  ARCHIVED: 'Arquivado',
};

const PRODUCT_STATUS_VARIANTS: Record<ProductStatus, BadgeVariant> = {
  ACTIVE: 'success',
  DRAFT: 'secondary',
  ARCHIVED: 'outline',
};

interface StatusBadgeProps {
  className?: string;
}

export function OrderStatusBadge({
  status,
  className,
}: StatusBadgeProps & { status: OrderStatus }) {
  return (
    <Badge variant={ORDER_STATUS_VARIANTS[status]} className={cn(className)}>
      {ORDER_STATUS_LABELS[status]}
    </Badge>
  );
}

export function PaymentStatusBadge({
  status,
  className,
}: StatusBadgeProps & { status: PaymentStatus }) {
  return (
    <Badge variant={PAYMENT_STATUS_VARIANTS[status]} className={cn(className)}>
      {PAYMENT_STATUS_LABELS[status]}
    </Badge>
  );
}

export function FulfillmentStatusBadge({
  status,
  className,
}: StatusBadgeProps & { status: FulfillmentStatus }) {
  return (
    <Badge variant={FULFILLMENT_STATUS_VARIANTS[status]} className={cn(className)}>
      {FULFILLMENT_STATUS_LABELS[status]}
    </Badge>
  );
}

export function StockLevelBadge({ level, className }: StatusBadgeProps & { level: StockLevel }) {
  return (
    <Badge variant={STOCK_LEVEL_VARIANTS[level]} className={cn(className)}>
      {STOCK_LEVEL_LABELS[level]}
    </Badge>
  );
}

export function ProductStatusBadge({
  status,
  className,
}: StatusBadgeProps & { status: ProductStatus }) {
  return (
    <Badge variant={PRODUCT_STATUS_VARIANTS[status]} className={cn(className)}>
      {PRODUCT_STATUS_LABELS[status]}
    </Badge>
  );
}
