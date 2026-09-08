/**
 * The API contract, written once and implemented on both sides.
 *
 * Every shape here mirrors exactly what the NestJS controllers return. Keeping
 * it in one file is what lets the dashboard be fully typed without pulling a
 * code-generation step into a project this size.
 *
 * Money is serialised as `number` (reais), because Prisma `Decimal` is
 * converted at the service boundary — the API never leaks Decimal objects.
 */

// --- Shared ----------------------------------------------------------------

export interface Paginated<T> {
  items: T[];
  page: number;
  perPage: number;
  total: number;
  totalPages: number;
  hasNextPage: boolean;
}

export type Platform = 'NUVEMSHOP' | 'SHOPIFY' | 'WOOCOMMERCE' | 'MANUAL';
export type ProductStatus = 'ACTIVE' | 'DRAFT' | 'ARCHIVED';
export type OrderStatus = 'OPEN' | 'CLOSED' | 'CANCELLED';
export type PaymentStatus =
  | 'PENDING'
  | 'AUTHORIZED'
  | 'PAID'
  | 'PARTIALLY_PAID'
  | 'PARTIALLY_REFUNDED'
  | 'REFUNDED'
  | 'VOIDED'
  | 'ABANDONED'
  | 'UNKNOWN';
export type FulfillmentStatus =
  | 'UNPACKED'
  | 'PARTIALLY_PACKED'
  | 'PACKED'
  | 'UNSHIPPED'
  | 'PARTIALLY_FULFILLED'
  | 'FULFILLED'
  | 'SHIPPED'
  | 'DELIVERED'
  | 'UNKNOWN';
export type StockLevel = 'OUT_OF_STOCK' | 'LOW_STOCK' | 'IN_STOCK' | 'UNTRACKED';
export type ConnectionStatus = 'CONNECTED' | 'DISCONNECTED' | 'ERROR';
export type SyncStatus = 'RUNNING' | 'SUCCESS' | 'PARTIAL' | 'FAILED';
export type SyncTrigger = 'INITIAL' | 'MANUAL' | 'WEBHOOK' | 'SCHEDULED';

// --- Auth ------------------------------------------------------------------

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: 'OWNER' | 'ADMIN' | 'STAFF';
}

export interface LoginResponse {
  user: AuthUser;
  /** Consumed server-side by the login Server Action, never sent to the client. */
  token: string;
  expiresInSeconds: number;
}

// --- Store -----------------------------------------------------------------

export interface StoreSummary {
  id: string;
  name: string;
  platform: Platform;
  domain: string | null;
  currency: string;
  lowStockThreshold: number;
  isDemo: boolean;
  lastSyncedAt: string | null;
  connectionStatus: ConnectionStatus | null;
  counts: {
    products: number;
    orders: number;
    customers: number;
  };
}

// --- Products --------------------------------------------------------------

export interface ProductVariantDto {
  id: string;
  externalId: string;
  name: string | null;
  sku: string | null;
  barcode: string | null;
  price: number;
  compareAtPrice: number | null;
  costPrice: number | null;
  stock: number | null;
  stockManaged: boolean;
  level: StockLevel;
  attributes: Record<string, string> | null;
  position: number;
}

export interface ProductListItem {
  id: string;
  externalId: string;
  name: string;
  status: ProductStatus;
  imageUrl: string | null;
  brand: string | null;
  categories: string[];
  /** Primary SKU — the first variant's, when it has one. */
  sku: string | null;
  priceMin: number;
  priceMax: number;
  totalStock: number | null;
  variantCount: number;
  lowestStockLevel: StockLevel;
  /**
   * `lowestStockLevel` is the worst level among the variants while `totalStock`
   * is their sum, so showing the two side by side reads as a contradiction (a
   * product with 141 units and one sold-out size looks sold out). These counts
   * let the UI say how many variations are affected instead of mislabelling the
   * whole product.
   */
  outOfStockVariants: number;
  lowStockVariants: number;
  updatedAt: string;
}

export interface ProductDetail extends ProductListItem {
  description: string | null;
  handle: string | null;
  tags: string[];
  images: string[];
  variants: ProductVariantDto[];
  externalCreatedAt: string | null;
  externalUpdatedAt: string | null;
  createdAt: string;
  /** Units sold and revenue generated across all valid orders. */
  performance: {
    unitsSold: number;
    revenue: number;
  };
}

export interface UpdateProductInput {
  name?: string;
  description?: string | null;
  status?: ProductStatus;
}

export interface UpdateVariantInput {
  price?: number;
  compareAtPrice?: number | null;
  costPrice?: number | null;
  stock?: number;
  sku?: string | null;
}

// --- Orders ----------------------------------------------------------------

export interface OrderListItem {
  id: string;
  number: number;
  customerName: string | null;
  customerId: string | null;
  contactEmail: string | null;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  fulfillmentStatus: FulfillmentStatus;
  total: number;
  currency: string;
  itemCount: number;
  placedAt: string;
}

export interface OrderItemDto {
  id: string;
  productId: string | null;
  name: string;
  variantName: string | null;
  sku: string | null;
  imageUrl: string | null;
  unitPrice: number;
  quantity: number;
  total: number;
}

export interface OrderDetail extends OrderListItem {
  contactName: string | null;
  contactPhone: string | null;
  subtotal: number;
  discount: number;
  shipping: number;
  tax: number;
  gateway: string | null;
  paymentMethod: string | null;
  shippingMethod: string | null;
  shippingCity: string | null;
  shippingState: string | null;
  shippingZip: string | null;
  trackingNumber: string | null;
  paidAt: string | null;
  cancelledAt: string | null;
  items: OrderItemDto[];
  /** True when this order counts toward revenue metrics. */
  countsAsRevenue: boolean;
}

// --- Customers -------------------------------------------------------------

export interface CustomerListItem {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  city: string | null;
  state: string | null;
  ordersCount: number;
  totalSpent: number;
  averageOrderValue: number;
  lastOrderAt: string | null;
}

export interface CustomerDetail extends CustomerListItem {
  externalId: string;
  document: string | null;
  note: string | null;
  acceptsMarketing: boolean;
  firstOrderAt: string | null;
  createdAt: string;
  orders: OrderListItem[];
}

// --- Inventory -------------------------------------------------------------

export interface InventoryRow {
  variantId: string;
  productId: string;
  productName: string;
  variantName: string | null;
  sku: string | null;
  imageUrl: string | null;
  price: number;
  costPrice: number | null;
  stock: number | null;
  stockManaged: boolean;
  level: StockLevel;
  status: ProductStatus;
}

export interface InventorySummary {
  outOfStock: number;
  lowStock: number;
  inStock: number;
  untracked: number;
  totalUnits: number;
  /** Sum of stock x cost price, only for variants that have a cost. */
  stockValueAtCost: number;
  stockValueAtPrice: number;
}

export interface InventoryResponse extends Paginated<InventoryRow> {
  summary: InventorySummary;
  lowStockThreshold: number;
}

// --- Analytics -------------------------------------------------------------

export interface MetricValue {
  value: number;
  previous: number;
  /** Percentage change vs. the previous period. Null when there is no base. */
  changePercent: number | null;
}

export interface AnalyticsOverview {
  range: { start: string; end: string };
  previousRange: { start: string; end: string };
  revenue: MetricValue;
  orders: MetricValue;
  averageOrderValue: MetricValue;
  unitsSold: MetricValue;
  /** Human-readable formulas, shown as tooltips in the UI. */
  definitions: Record<string, string>;
}

export interface RevenuePoint {
  date: string;
  revenue: number;
  orders: number;
}

export interface RevenueSeries {
  granularity: 'day' | 'week' | 'month';
  points: RevenuePoint[];
  /** Same length and buckets as `points`, shifted one period back. */
  previousPoints: RevenuePoint[];
}

export interface TopProduct {
  productId: string | null;
  name: string;
  imageUrl: string | null;
  sku: string | null;
  unitsSold: number;
  revenue: number;
}

export interface CustomerAnalytics {
  newCustomers: MetricValue;
  returningCustomers: MetricValue;
  topCustomers: Array<{
    id: string;
    name: string;
    ordersCount: number;
    totalSpent: number;
  }>;
}

// --- Integrations ----------------------------------------------------------

export interface SyncRunSummary {
  id: string;
  trigger: SyncTrigger;
  status: SyncStatus;
  resource: string;
  startedAt: string;
  finishedAt: string | null;
  stats: Record<string, { created: number; updated: number; failed: number }> | null;
  error: string | null;
}

export interface IntegrationStatus {
  platform: Platform;
  /** False when the server is missing the app credentials for this platform. */
  configured: boolean;
  connected: boolean;
  status: ConnectionStatus | null;
  storeId: string | null;
  storeName: string | null;
  storeDomain: string | null;
  scope: string | null;
  connectedAt: string | null;
  lastSyncedAt: string | null;
  lastError: string | null;
  lastSyncRun: SyncRunSummary | null;
}

export interface ApiError {
  statusCode: number;
  error: string;
  message: string;
  details?: Array<{ path: string; message: string }>;
  path: string;
  timestamp: string;
}
