import { Injectable, Logger } from '@nestjs/common';
import type { OrderChannel, OrderSource, Prisma, Store } from '@prisma/client';
import {
  resolveStockLevel,
  type FulfillmentStatus,
  type OrderStatus,
  type PaymentStatus,
  type ProductStatus,
  type StockLevel,
} from '../../domain/ecommerce/entities';
import type { CommissionBasis } from '../../domain/pricing/profit';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { resolveDateRange } from '../analytics/date-range';
import { StoreScopeService } from '../stores/store-scope.service';
import {
  revenueOrderFilter,
  toNumber,
  todayInTimezone,
  type CommissionStatusValue,
  type CommissionsExportQuery,
  type ExportResource,
} from './operations.schemas';

/**
 * "Me manda em Excel."
 *
 * Everything below exists because of how pt-BR Excel actually behaves, not
 * because of what the CSV standard says:
 *
 *   - the separator is ';'. In a pt-BR locale the comma is the DECIMAL mark, so
 *     a comma-separated file opens as one mangled column;
 *   - the file starts with a UTF-8 BOM, without which "Comissões" arrives as
 *     "ComissÃµes";
 *   - money is written 1234,56 and dates dd/MM/yyyy, so the cells land as
 *     numbers and dates instead of as text nobody can total;
 *   - lines end in CRLF, which is what the format specifies and what Excel
 *     expects.
 *
 * Everything the operator reads is in Portuguese; the resource names in the URL
 * stay English, like every other identifier in the codebase.
 */

/** A rendered file, ready for the response. */
export interface CsvFile {
  filename: string;
  content: string;
}

/** Header plus body, already stringified — rendering never sees a raw value. */
interface Table {
  header: string[];
  rows: string[][];
}

/**
 * Row cap. An export is a spreadsheet someone opens, not a database dump: past
 * ten thousand rows Excel starts to crawl and the request starts to cost real
 * memory. Orders and commissions come back newest first, so the cap keeps the
 * relevant end of the history, and the from/to filters are how an operator
 * reaches further back a slice at a time.
 */
const MAX_EXPORT_ROWS = 10_000;

const DELIMITER = ';';
const NEWLINE = '\r\n';
/** U+FEFF, written as an escape so it is visible in the source. */
const BOM = '\uFEFF';

// --- Portuguese labels -----------------------------------------------------
//
// Spelled the way the dashboard spells them (components/shared/status-badge),
// so a status never reads one way on screen and another in the spreadsheet.

const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  OPEN: 'Aberto',
  CLOSED: 'Concluído',
  CANCELLED: 'Cancelado',
};

const PAYMENT_STATUS_LABELS: Record<PaymentStatus, string> = {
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

const FULFILLMENT_STATUS_LABELS: Record<FulfillmentStatus, string> = {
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

const PRODUCT_STATUS_LABELS: Record<ProductStatus, string> = {
  ACTIVE: 'Ativo',
  DRAFT: 'Rascunho',
  ARCHIVED: 'Arquivado',
};

const STOCK_LEVEL_LABELS: Record<StockLevel, string> = {
  OUT_OF_STOCK: 'Sem estoque',
  LOW_STOCK: 'Estoque baixo',
  IN_STOCK: 'Em estoque',
  UNTRACKED: 'Sem controle',
};

const ORDER_SOURCE_LABELS: Record<OrderSource, string> = {
  PLATFORM: 'Plataforma',
  MANUAL: 'Manual',
};

const ORDER_CHANNEL_LABELS: Record<OrderChannel, string> = {
  ONLINE_STORE: 'Loja online',
  INSTAGRAM: 'Instagram',
  WHATSAPP: 'WhatsApp',
  IN_PERSON: 'Presencial',
  MARKETPLACE: 'Marketplace',
  OTHER: 'Outro',
};

const COMMISSION_BASIS_LABELS: Record<CommissionBasis, string> = {
  COUPON_DISCOUNT: 'Desconto do cupom',
  ITEMS_SUBTOTAL: 'Subtotal dos itens',
  ORDER_NET_REVENUE: 'Receita líquida do pedido',
};

const COMMISSION_STATUS_LABELS: Record<CommissionStatusValue, string> = {
  PENDING: 'Pendente',
  APPROVED: 'Aprovada',
  PAID: 'Paga',
  CANCELLED: 'Cancelada',
};

/** ASCII on purpose: a plain filename needs no RFC 5987 header encoding. */
const RESOURCE_FILENAMES: Record<ExportResource, string> = {
  orders: 'pedidos',
  products: 'produtos',
  customers: 'clientes',
  inventory: 'estoque',
  commissions: 'comissoes',
};

@Injectable()
export class ExportService {
  private readonly logger = new Logger(ExportService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storeScope: StoreScopeService,
  ) {}

  async build(
    resource: ExportResource,
    query: CommissionsExportQuery,
  ): Promise<CsvFile> {
    const store = await this.storeScope.resolve(query.storeId);
    const table = await this.tableFor(resource, store, query);

    if (table.rows.length === MAX_EXPORT_ROWS) {
      this.logger.warn(
        `Exportação de ${resource} atingiu o limite de ${MAX_EXPORT_ROWS} linhas.`,
      );
    }

    return {
      filename: filenameFor(resource, store.timezone),
      content: renderCsv(table),
    };
  }

  private tableFor(
    resource: ExportResource,
    store: Store,
    query: CommissionsExportQuery,
  ): Promise<Table> {
    switch (resource) {
      case 'orders':
        return this.ordersTable(store, query);
      case 'products':
        return this.productsTable(store);
      case 'customers':
        return this.customersTable(store);
      case 'inventory':
        return this.inventoryTable(store);
      case 'commissions':
        return this.commissionsTable(store, query);
    }
  }

  /**
   * Every order, not only the ones that count as revenue: an export is the
   * ledger, and the status columns say plainly what each row is. Filtering the
   * cancellations out here would leave the owner unable to audit them at all.
   */
  private async ordersTable(
    store: Store,
    query: CommissionsExportQuery,
  ): Promise<Table> {
    const placedAt = placedAtFilter(store, query);

    const orders = await this.prisma.order.findMany({
      where: { storeId: store.id, ...(placedAt ? { placedAt } : {}) },
      select: {
        number: true,
        placedAt: true,
        contactName: true,
        contactEmail: true,
        contactPhone: true,
        status: true,
        paymentStatus: true,
        fulfillmentStatus: true,
        source: true,
        channel: true,
        isOnDemand: true,
        subtotal: true,
        discount: true,
        discountCoupon: true,
        shipping: true,
        total: true,
        paymentMethod: true,
        cardBrand: true,
        installments: true,
        shippingCity: true,
        shippingState: true,
        trackingNumber: true,
        notes: true,
        customer: { select: { name: true, email: true, phone: true } },
        items: { select: { quantity: true } },
        coupons: { select: { code: true } },
      },
      orderBy: [{ placedAt: 'desc' }, { number: 'desc' }],
      take: MAX_EXPORT_ROWS,
    });

    return {
      header: [
        'Número',
        'Data',
        'Cliente',
        'E-mail',
        'Telefone',
        'Status',
        'Pagamento',
        'Envio',
        'Origem',
        'Canal',
        'Sob demanda',
        'Itens',
        'Subtotal',
        'Desconto',
        'Desconto do cupom',
        'Frete',
        'Total',
        'Meio de pagamento',
        'Bandeira',
        'Parcelas',
        'Cupons',
        'Cidade',
        'UF',
        'Rastreio',
        'Observações',
      ],
      rows: orders.map((order) => [
        String(order.number),
        date(order.placedAt, store.timezone),
        text(order.customer?.name ?? order.contactName),
        text(order.customer?.email ?? order.contactEmail),
        text(order.customer?.phone ?? order.contactPhone),
        ORDER_STATUS_LABELS[order.status],
        PAYMENT_STATUS_LABELS[order.paymentStatus],
        FULFILLMENT_STATUS_LABELS[order.fulfillmentStatus],
        ORDER_SOURCE_LABELS[order.source],
        order.channel ? ORDER_CHANNEL_LABELS[order.channel] : '',
        yesNo(order.isOnDemand),
        String(order.items.reduce((units, item) => units + item.quantity, 0)),
        decimal(order.subtotal),
        decimal(order.discount),
        decimal(order.discountCoupon),
        decimal(order.shipping),
        decimal(order.total),
        text(order.paymentMethod),
        text(order.cardBrand),
        order.installments === null ? '' : String(order.installments),
        text(order.coupons.map((coupon) => coupon.code).join(', ')),
        text(order.shippingCity),
        text(order.shippingState),
        text(order.trackingNumber),
        text(order.notes),
      ]),
    };
  }

  /**
   * One row per variation, because that is the level a price and a cost exist
   * at. Margin is deliberately absent: the unit margin is the pricing module's
   * number, computed by the profit engine, and restating that arithmetic here
   * would create a second definition of it. Price and cost are both in the
   * sheet, so the owner can put a formula in a column of their own.
   */
  private async productsTable(store: Store): Promise<Table> {
    const variants = await this.prisma.productVariant.findMany({
      where: { product: { storeId: store.id } },
      select: {
        name: true,
        sku: true,
        barcode: true,
        price: true,
        compareAtPrice: true,
        costPrice: true,
        stock: true,
        product: {
          select: { name: true, status: true, brand: true, categories: true },
        },
      },
      orderBy: [{ product: { name: 'asc' } }, { position: 'asc' }, { id: 'asc' }],
      take: MAX_EXPORT_ROWS,
    });

    return {
      header: [
        'Produto',
        'Variação',
        'SKU',
        'Código de barras',
        'Status',
        'Marca',
        'Categorias',
        'Preço',
        'Preço comparativo',
        'Custo',
        'Estoque',
      ],
      rows: variants.map((variant) => [
        text(variant.product.name),
        text(variant.name),
        text(variant.sku),
        text(variant.barcode),
        PRODUCT_STATUS_LABELS[variant.product.status],
        text(variant.product.brand),
        text(variant.product.categories.join(', ')),
        decimal(variant.price),
        decimal(variant.compareAtPrice),
        decimal(variant.costPrice),
        variant.stock === null ? '' : String(variant.stock),
      ]),
    };
  }

  private async customersTable(store: Store): Promise<Table> {
    // One groupBy for the whole file: ordersCount / totalSpent / lastOrderAt
    // are read-time aggregates, and a query per customer would turn a ten
    // thousand row export into ten thousand round trips.
    const [customers, aggregates] = await Promise.all([
      this.prisma.customer.findMany({
        where: { storeId: store.id },
        select: {
          id: true,
          name: true,
          email: true,
          phone: true,
          document: true,
          city: true,
          state: true,
          acceptsMarketing: true,
          createdAt: true,
        },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        take: MAX_EXPORT_ROWS,
      }),
      this.prisma.order.groupBy({
        by: ['customerId'],
        where: { storeId: store.id, ...revenueOrderFilter },
        _count: { _all: true },
        _sum: { total: true },
        _max: { placedAt: true },
      }),
    ]);

    const statsByCustomer = new Map<string, CustomerStats>();
    for (const row of aggregates) {
      if (!row.customerId) continue;
      statsByCustomer.set(row.customerId, {
        orders: row._count._all,
        spent: toNumber(row._sum.total),
        lastOrderAt: row._max.placedAt,
      });
    }

    return {
      header: [
        'Nome',
        'E-mail',
        'Telefone',
        'Documento',
        'Cidade',
        'UF',
        'Pedidos',
        'Total gasto',
        'Ticket médio',
        'Último pedido',
        'Aceita marketing',
        'Cliente desde',
      ],
      rows: customers.map((customer) => {
        const stats = statsByCustomer.get(customer.id);
        const orders = stats?.orders ?? 0;
        const spent = stats?.spent ?? 0;

        return [
          text(customer.name),
          text(customer.email),
          text(customer.phone),
          text(customer.document),
          text(customer.city),
          text(customer.state),
          String(orders),
          decimal(spent),
          decimal(orders > 0 ? spent / orders : 0),
          date(stats?.lastOrderAt ?? null, store.timezone),
          yesNo(customer.acceptsMarketing),
          date(customer.createdAt, store.timezone),
        ];
      }),
    };
  }

  /**
   * The shelf, valued. `resolveStockLevel` is the same function the inventory
   * screen classifies with, so a variation cannot be "Estoque baixo" in the app
   * and something else in the sheet, and the value follows the dead stock
   * convention: cost when it is known, price when it is not.
   */
  private async inventoryTable(store: Store): Promise<Table> {
    const variants = await this.prisma.productVariant.findMany({
      where: { product: { storeId: store.id } },
      select: {
        name: true,
        sku: true,
        stock: true,
        stockManaged: true,
        price: true,
        costPrice: true,
        product: { select: { name: true } },
      },
      orderBy: [{ product: { name: 'asc' } }, { position: 'asc' }, { id: 'asc' }],
      take: MAX_EXPORT_ROWS,
    });

    return {
      header: [
        'Produto',
        'Variação',
        'SKU',
        'Situação',
        'Estoque',
        'Custo',
        'Preço',
        'Valor em estoque',
      ],
      rows: variants.map((variant) => {
        const price = toNumber(variant.price);
        const cost = variant.costPrice === null ? null : toNumber(variant.costPrice);
        const level = resolveStockLevel(
          variant.stock,
          variant.stockManaged,
          store.lowStockThreshold,
        );

        return [
          text(variant.product.name),
          text(variant.name),
          text(variant.sku),
          STOCK_LEVEL_LABELS[level],
          variant.stock === null ? '' : String(variant.stock),
          decimal(variant.costPrice),
          decimal(variant.price),
          variant.stock === null ? '' : decimal(variant.stock * (cost ?? price)),
        ];
      }),
    };
  }

  /**
   * The payout ledger, read straight from the table rather than through the
   * partner screens: an export must not depend on the surface it dumps.
   */
  private async commissionsTable(
    store: Store,
    query: CommissionsExportQuery,
  ): Promise<Table> {
    const placedAt = placedAtFilter(store, query);

    const entries = await this.prisma.commissionEntry.findMany({
      where: {
        storeId: store.id,
        ...(query.status ? { status: query.status } : {}),
        ...(query.partnerId ? { partnerId: query.partnerId } : {}),
        ...(query.couponId ? { couponId: query.couponId } : {}),
        ...(query.period ? { period: query.period } : {}),
        ...(placedAt ? { order: { placedAt } } : {}),
      },
      select: {
        basis: true,
        basisAmount: true,
        ratePercent: true,
        amount: true,
        status: true,
        period: true,
        paidAt: true,
        note: true,
        partner: { select: { name: true, handle: true } },
        coupon: { select: { code: true } },
        order: {
          select: {
            number: true,
            placedAt: true,
            total: true,
            contactName: true,
            customer: { select: { name: true } },
          },
        },
      },
      orderBy: [{ period: 'desc' }, { createdAt: 'desc' }],
      take: MAX_EXPORT_ROWS,
    });

    return {
      header: [
        'Período',
        'Parceiro',
        'Perfil',
        'Cupom',
        'Pedido',
        'Data do pedido',
        'Cliente',
        'Total do pedido',
        'Base de cálculo',
        'Valor base',
        'Percentual',
        'Comissão',
        'Status',
        'Pago em',
        'Observação',
      ],
      rows: entries.map((entry) => [
        text(entry.period),
        text(entry.partner.name),
        text(entry.partner.handle),
        text(entry.coupon.code),
        String(entry.order.number),
        date(entry.order.placedAt, store.timezone),
        text(entry.order.customer?.name ?? entry.order.contactName),
        decimal(entry.order.total),
        COMMISSION_BASIS_LABELS[entry.basis],
        decimal(entry.basisAmount),
        decimal(entry.ratePercent),
        decimal(entry.amount),
        COMMISSION_STATUS_LABELS[entry.status],
        date(entry.paidAt, store.timezone),
        text(entry.note),
      ]),
    };
  }
}

interface CustomerStats {
  orders: number;
  spent: number;
  lastOrderAt: Date | null;
}

// --- Rendering -------------------------------------------------------------

function renderCsv(table: Table): string {
  const lines = [table.header, ...table.rows].map((row) =>
    row.map(escape).join(DELIMITER),
  );

  return BOM + lines.join(NEWLINE) + NEWLINE;
}

/** RFC 4180 quoting: wrap, and double every quote inside. */
function escape(value: string): string {
  const mustQuote =
    value.includes(DELIMITER) ||
    value.includes('"') ||
    value.includes('\n') ||
    value.includes('\r');

  return mustQuote ? `"${value.replace(/"/g, '""')}"` : value;
}

function filenameFor(resource: ExportResource, timezone: string | null): string {
  const [year, month, day] = todayInTimezone(timezone).split('-');
  return `${RESOURCE_FILENAMES[resource]}-${day}-${month}-${year}.csv`;
}

// --- Field formatting ------------------------------------------------------

/**
 * Free text, made inert.
 *
 * A cell starting with `=`, `+`, `-` or `@` is a FORMULA to Excel, and names,
 * notes and coupon codes all arrive from outside. The leading apostrophe is the
 * standard defence: the spreadsheet reads the cell as text and does not display
 * the mark. No number is ever formatted here, so no amount is mangled by it.
 */
function text(value: string | null | undefined): string {
  if (!value) return '';
  return /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
}

/** Money and percentages: two decimals, comma separator, no thousands mark. */
function decimal(value: Prisma.Decimal | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  return toNumber(value).toFixed(2).replace('.', ',');
}

/** dd/MM/yyyy, on the calendar day the store's own clock was reading. */
function date(value: Date | null | undefined, timezone: string | null): string {
  if (!value) return '';
  const [year, month, day] = todayInTimezone(timezone, value).split('-');
  return `${day}/${month}/${year}`;
}

function yesNo(value: boolean): string {
  return value ? 'Sim' : 'Não';
}

// --- Filters ---------------------------------------------------------------

/**
 * `from` and `to` are inclusive calendar days in the store's timezone, and
 * either may stand alone: `from` by itself means "desde", `to` by itself "até".
 */
function placedAtFilter(
  store: Store,
  query: CommissionsExportQuery,
): { gte?: Date; lt?: Date } | undefined {
  const filter: { gte?: Date; lt?: Date } = {};

  if (query.from) {
    filter.gte = dayRange(query.from, store.timezone).start;
  }
  if (query.to) {
    filter.lt = dayRange(query.to, store.timezone).end;
  }

  return filter.gte || filter.lt ? filter : undefined;
}

function dayRange(day: string, timezone: string): { start: Date; end: Date } {
  return resolveDateRange({ range: 'custom', from: day, to: day }, timezone);
}
