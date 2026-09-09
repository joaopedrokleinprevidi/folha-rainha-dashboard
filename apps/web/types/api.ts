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
  /** What the owner pays themselves per month. Only in the month's result. */
  ownerMonthlySalary: number | null;
  currency: string;
  lowStockThreshold: number;
  monthlyRevenueGoal: number | null;
  shippingIsPassThrough: boolean;
  deadStockDays: number;
  isDemo: boolean;
  lastSyncedAt: string | null;
  connectionStatus: ConnectionStatus | null;
  counts: {
    products: number;
    orders: number;
    customers: number;
  };
}

export interface UpdateStoreInput {
  lowStockThreshold?: number;
  monthlyRevenueGoal?: number | null;
  /** Null clears it, and the month's result then warns it is pricing work at zero. */
  ownerMonthlySalary?: number | null;
  shippingIsPassThrough?: boolean;
  deadStockDays?: number;
}

/** Progress against the month's revenue target, for the dashboard header. */
export interface GoalProgress {
  goal: number | null;
  achieved: number;
  percent: number | null;
  /** Straight-line pace: where the month should be by today. */
  expectedByNow: number | null;
  daysElapsed: number;
  daysInMonth: number;
  projected: number | null;
  onTrack: boolean | null;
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
  /**
   * Only on the response to a write that reached the platform but could not be
   * read back. The change IS live on the storefront; this panel may be showing
   * a stale aggregate until the next sync. Never present on a read.
   */
  warning?: string;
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

/**
 * PLATFORM rows are owned by the sync and are read-only here; MANUAL rows were
 * typed into the dashboard and are the only ones /api/sales will edit.
 */
export type OrderSource = 'PLATFORM' | 'MANUAL';

/**
 * Where the sale actually happened. The whole reason manual sales exist: the
 * storefront's own reports cannot see an Instagram DM or a WhatsApp order.
 */
export type OrderChannel =
  | 'ONLINE_STORE'
  | 'INSTAGRAM'
  | 'WHATSAPP'
  | 'IN_PERSON'
  | 'MARKETPLACE'
  | 'OTHER';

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
  source: OrderSource;
  /** Null on anything synced — no platform reports a channel. */
  channel: OrderChannel | null;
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
  /** Normalised method — what a PaymentFeeRule is actually matched on. */
  paymentMethodKind: PaymentMethodKind;
  cardBrand: string | null;
  installments: number | null;
  /** Replaces the fee rules for this order alone. Null means "use the rules". */
  feeOverride: number | null;
  /** Produced for this order, so it never consumed shelf stock. */
  isOnDemand: boolean;
  notes: string | null;
  /** Money lines the platform knows nothing about. */
  adjustments: OrderAdjustmentDto[];
  /**
   * Only on the response to a manual sale whose stock decrement did not reach
   * the storefront. The sale IS registered; the shelf on the platform is not,
   * and the next sync will overwrite the local decrement. Never on a read.
   */
  warning?: string;
  /** Their net effect on profit: positive costs money, negative adds it. */
  adjustmentsTotal: number;
}

// --- Manual sales ----------------------------------------------------------
//
// Sales closed on Instagram or WhatsApp exist nowhere but here. Registering one
// moves stock, revenue and profit exactly like a synced sale — which is why the
// API answers with the ordinary `OrderDetail` and not a shape of its own.

export interface ManualSaleItemInput {
  variantId: string;
  quantity: number;
  /** Absent means "sell it at the variant's current price". */
  unitPrice?: number;
}

/** An existing customer is named by id; a new one is typed in here. */
export interface ManualSaleCustomerInput {
  name: string;
  email?: string | null;
  phone?: string | null;
}

export interface CreateManualSaleInput {
  /** Defaults to now. `AAAA-MM-DD` or a full ISO timestamp. */
  placedAt?: string;
  channel: OrderChannel;
  /** Mutually exclusive with `customer`. */
  customerId?: string;
  customer?: ManualSaleCustomerInput;
  items: ManualSaleItemInput[];
  /** Rejected when larger than the subtotal the server computes. */
  discount?: number;
  shipping?: number;
  paymentMethodKind: PaymentMethodKind;
  cardBrand?: string | null;
  installments?: number | null;
  gateway?: string | null;
  feeOverride?: number | null;
  /** True leaves stock completely untouched: the goods were made to order. */
  isOnDemand?: boolean;
  notes?: string | null;
  /** Links the sale to a coupon so the partner is credited. */
  couponCode?: string;
  /** Defaults to PAID. */
  paymentStatus?: PaymentStatus;
  /** Defaults to DELIVERED. */
  fulfillmentStatus?: FulfillmentStatus;
  storeId?: string;
}

/**
 * Items are deliberately absent: changing a line would have to move stock,
 * re-price the order and re-cut its commissions, so the sale is deleted and
 * typed again instead.
 */
export interface UpdateManualSaleInput {
  placedAt?: string;
  channel?: OrderChannel;
  paymentStatus?: PaymentStatus;
  fulfillmentStatus?: FulfillmentStatus;
  paymentMethodKind?: PaymentMethodKind;
  cardBrand?: string | null;
  installments?: number | null;
  gateway?: string | null;
  feeOverride?: number | null;
  notes?: string | null;
  discount?: number;
  shipping?: number;
}

// --- Order adjustments -----------------------------------------------------
//
// The unexpected money a sale costs: a reprint, a courier that charged extra, a
// package sent twice. Works on ANY order, synced or manual.

/** `EXTRA_INCOME` adds to profit; the other three take away from it. */
export type AdjustmentKind =
  | 'EXTRA_COST'
  | 'EXTRA_FEE'
  | 'EXTRA_DISCOUNT'
  | 'EXTRA_INCOME';

export interface OrderAdjustmentDto {
  id: string;
  orderId: string;
  orderNumber: number;
  orderPlacedAt: string;
  productId: string | null;
  productName: string | null;
  variantId: string | null;
  variantName: string | null;
  sku: string | null;
  kind: AdjustmentKind;
  description: string;
  /** Always positive, as stored. `kind` decides the direction. */
  amount: number;
  /** What it does to profit: positive costs money, negative adds it. */
  signedAmount: number;
  createdAt: string;
}

export interface CreateAdjustmentInput {
  kind: AdjustmentKind;
  description: string;
  /** Always positive — never negate it, the kind carries the sign. */
  amount: number;
  /** Links the cost to a product, so its screen can show what keeps happening. */
  productId?: string;
  /** Fills `productId` in on its own when only the variant is known. */
  variantId?: string;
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
  /**
   * Only on the response to a write that reached the platform but could not be
   * read back. The storefront WAS changed; this panel may be stale until the
   * next sync. Never present on a read.
   */
  warning?: string;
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

// --- Pricing & profitability -----------------------------------------------

export type PaymentMethodKind =
  | 'PIX'
  | 'CREDIT_CARD'
  | 'DEBIT_CARD'
  | 'BOLETO'
  | 'WALLET'
  | 'BANK_TRANSFER'
  | 'CASH'
  | 'OTHER';

export type CouponType = 'PERCENTAGE' | 'ABSOLUTE' | 'SHIPPING' | 'UNKNOWN';
export type CommissionBasis = 'COUPON_DISCOUNT' | 'ITEMS_SUBTOTAL' | 'ORDER_NET_REVENUE';
export type CommissionStatus = 'PENDING' | 'APPROVED' | 'PAID' | 'CANCELLED';
/** How much of what was sold has a known cost. */
export type CostCoverage = 'COMPLETE' | 'PARTIAL' | 'MISSING';

export interface ProfitBreakdown {
  grossRevenue: number;
  discounts: number;
  netRevenue: number;
  cogs: number;
  paymentFee: number;
  commissions: number;
  /** Manual per-order lines. Positive costs money, negative gave it back. */
  adjustments: number;
  /**
   * Costs that came from a cost rule — packaging, printing, a royalty. Its own
   * line, never folded into the CMV, because "estampa me custou R$ 340" is the
   * question those rules exist to answer.
   */
  ruleCosts: number;
  netProfit: number;
  marginPercent: number | null;
  grossMarginPercent: number | null;
  costCoverage: CostCoverage;
}

export interface PricingOverview {
  range: { start: string; end: string };
  previousRange: { start: string; end: string };
  current: ProfitBreakdown;
  previous: ProfitBreakdown;
  changes: {
    netRevenue: number | null;
    netProfit: number | null;
    marginPercent: number | null;
  };
  /** Orders whose items are missing a cost, so profit is understated. */
  ordersMissingCost: number;
  ordersConsidered: number;
  /** Variants with no costPrice at all — the work list for /pricing/costs. */
  variantsMissingCost: number;
  /** Per-method split, so the owner sees what each payment channel really costs. */
  byPaymentMethod: Array<{
    method: PaymentMethodKind;
    orders: number;
    netRevenue: number;
    paymentFee: number;
    effectiveFeePercent: number | null;
    hasRule: boolean;
  }>;
  definitions: Record<string, string>;
}

export interface ProductProfitRow {
  productId: string | null;
  variantId: string | null;
  name: string;
  variantName: string | null;
  sku: string | null;
  imageUrl: string | null;
  unitsSold: number;
  grossRevenue: number;
  netRevenue: number;
  cogs: number;
  grossProfit: number;
  marginPercent: number | null;
  costCoverage: CostCoverage;
}

/** One editable row on the bulk cost screen. */
export interface CostRow {
  variantId: string;
  productId: string;
  productName: string;
  variantName: string | null;
  sku: string | null;
  imageUrl: string | null;
  price: number;
  costPrice: number | null;
  marginPercent: number | null;
  unitsSold90d: number;
}

/**
 * Um produto e suas variações — o item da fila de custos.
 *
 * A tela lista PRODUTOS e abre um accordion com as peças, porque é assim que o
 * operador pensa ("a camiseta Laroyê custa 32 a peça"), e porque paginar por
 * variação partiria um produto ao meio na virada de página.
 *
 * `marginPercent` é null enquanto qualquer variação estiver sem custo: uma
 * margem calculada sobre parte das peças é um número exato que engana.
 */
export interface ProductCostGroup {
  productId: string;
  productName: string;
  imageUrl: string | null;
  categories: string[];
  priceMin: number;
  priceMax: number;
  variantCount: number;
  variantsWithoutCost: number;
  marginPercent: number | null;
  unitsSold90d: number;
  variants: CostRow[];
}

export interface CostsResponse extends Paginated<ProductCostGroup> {
  /** Conta VARIAÇÕES, não produtos: é a fila real de trabalho. */
  summary: { total: number; withCost: number; withoutCost: number };
}

export interface PaymentFeeRuleDto {
  id: string;
  label: string;
  gateway: string | null;
  method: PaymentMethodKind;
  cardBrand: string | null;
  installmentsMin: number | null;
  installmentsMax: number | null;
  percentFee: number;
  fixedFee: number;
  priority: number;
  isActive: boolean;
  notes: string | null;
  /** Orders in the last 90 days this rule was the one that matched. */
  matchedOrders90d: number;
}

export interface PaymentFeeRuleInput {
  label: string;
  gateway?: string | null;
  method: PaymentMethodKind;
  cardBrand?: string | null;
  installmentsMin?: number | null;
  installmentsMax?: number | null;
  percentFee: number;
  fixedFee: number;
  priority?: number;
  isActive?: boolean;
  notes?: string | null;
}

// --- Partners, coupons and commissions -------------------------------------

export interface CouponDto {
  id: string;
  externalId: string | null;
  code: string;
  type: CouponType;
  value: number;
  isValid: boolean;
  maxUses: number | null;
  platformUsedCount: number | null;
  startsAt: string | null;
  endsAt: string | null;
  minPrice: number | null;
  partnerId: string | null;
  partnerName: string | null;
  commissionBasis: CommissionBasis;
  commissionPercent: number | null;
  /** Redemptions we can actually see in synced orders. */
  ordersCount: number;
  revenueGenerated: number;
  discountGiven: number;
  commissionAccrued: number;
}

export interface CouponInput {
  partnerId?: string | null;
  commissionBasis?: CommissionBasis;
  commissionPercent?: number | null;
}

export interface PartnerListItem {
  id: string;
  name: string;
  handle: string | null;
  email: string | null;
  phone: string | null;
  isActive: boolean;
  couponCodes: string[];
  ordersCount: number;
  revenueGenerated: number;
  commissionPending: number;
  commissionPaid: number;
}

export interface PartnerDetail extends PartnerListItem {
  document: string | null;
  notes: string | null;
  defaultCommissionPercent: number | null;
  createdAt: string;
  coupons: CouponDto[];
  /** Commission totals bucketed by "YYYY-MM", newest first. */
  periods: Array<{
    period: string;
    orders: number;
    revenueGenerated: number;
    commissionTotal: number;
    pending: number;
    approved: number;
    paid: number;
  }>;
}

export interface PartnerInput {
  name: string;
  handle?: string | null;
  email?: string | null;
  phone?: string | null;
  document?: string | null;
  notes?: string | null;
  isActive?: boolean;
  defaultCommissionPercent?: number | null;
}

export interface CommissionEntryDto {
  id: string;
  orderId: string;
  orderNumber: number;
  orderPlacedAt: string;
  orderTotal: number;
  customerName: string | null;
  couponId: string;
  couponCode: string;
  partnerId: string;
  partnerName: string;
  basis: CommissionBasis;
  basisAmount: number;
  ratePercent: number;
  amount: number;
  status: CommissionStatus;
  period: string;
  paidAt: string | null;
  note: string | null;
}

export interface CommissionsResponse extends Paginated<CommissionEntryDto> {
  summary: {
    total: number;
    pending: number;
    approved: number;
    paid: number;
    cancelled: number;
  };
}

/** What is owed to each partner in a period — the payout sheet. */
export interface PayoutRow {
  partnerId: string;
  partnerName: string;
  handle: string | null;
  period: string;
  orders: number;
  revenueGenerated: number;
  commissionTotal: number;
  pending: number;
  approved: number;
  paid: number;
}

/** POST /commissions/bulk-status — how many entries actually changed status. */
export interface BulkCommissionStatusResult {
  updated: number;
}

// --- Operational lists -----------------------------------------------------

export interface RestockRow {
  variantId: string;
  productId: string;
  productName: string;
  variantName: string | null;
  sku: string | null;
  imageUrl: string | null;
  stock: number;
  /** Units sold per day over the lookback window. */
  dailyVelocity: number;
  /** stock / dailyVelocity. Null when nothing sold in the window. */
  daysOfStock: number | null;
  unitsSold: number;
  /** Units to buy to reach the configured cover, rounded up. */
  suggestedQuantity: number;
  price: number;
  costPrice: number | null;
}

export interface RestockResponse {
  items: RestockRow[];
  lookbackDays: number;
  coverDays: number;
  /** Sum of suggestedQuantity x costPrice, when costs are known. */
  estimatedCost: number | null;
}

export interface DeadStockRow {
  variantId: string;
  productId: string;
  productName: string;
  variantName: string | null;
  sku: string | null;
  imageUrl: string | null;
  stock: number;
  price: number;
  costPrice: number | null;
  /** Capital sitting on the shelf: stock x (cost ?? price). */
  tiedUpValue: number;
  lastSoldAt: string | null;
  daysSinceLastSale: number | null;
}

export interface DeadStockResponse extends Paginated<DeadStockRow> {
  thresholdDays: number;
  totalTiedUpValue: number;
}

export interface LapsedCustomerRow {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  ordersCount: number;
  totalSpent: number;
  averageOrderValue: number;
  lastOrderAt: string;
  daysSinceLastOrder: number;
}

export interface LapsedCustomersResponse extends Paginated<LapsedCustomerRow> {
  thresholdDays: number;
  minOrders: number;
}

/** Grouped by product so the operator picks each SKU once for the whole batch. */
export interface PickingListLine {
  productId: string | null;
  variantId: string | null;
  name: string;
  variantName: string | null;
  sku: string | null;
  imageUrl: string | null;
  quantity: number;
  orderNumbers: number[];
}

export interface PickingListResponse {
  range: { start: string; end: string };
  orders: Array<{
    id: string;
    number: number;
    customerName: string | null;
    itemCount: number;
    shippingMethod: string | null;
    shippingCity: string | null;
    shippingState: string | null;
  }>;
  lines: PickingListLine[];
  totalUnits: number;
}

export interface ApiError {
  statusCode: number;
  error: string;
  message: string;
  details?: Array<{ path: string; message: string }>;
  path: string;
  timestamp: string;
}

// --- Finance: what the month cost, and whose money is inside ----------------

export type ExpenseCategory =
  | 'PESSOAS'
  | 'FERRAMENTAS'
  | 'INSUMOS'
  | 'MARKETING'
  | 'EQUIPAMENTO'
  | 'IMPOSTOS'
  | 'FRETE_ENVIO'
  | 'COMPRA_MERCADORIA'
  | 'FRETE_COMPRA'
  | 'OUTROS';

export type ExpenseRecurrence = 'ONE_OFF' | 'MONTHLY';
export type CapitalDirection = 'CONTRIBUTION' | 'WITHDRAWAL';

export interface Expense {
  id: string;
  description: string;
  category: ExpenseCategory;
  amount: number;
  recurrence: ExpenseRecurrence;
  /** `YYYY-MM`. The month a one-off spend belongs to. */
  competenceMonth: string | null;
  startsOn: string | null;
  endsOn: string | null;
  recognitionMonths: number;
  paidOn: string | null;
  installmentIndex: number | null;
  installmentCount: number | null;
  source: 'MANUAL' | 'META_ADS';
  notes: string | null;
  recognizedThisMonth: number;
  cashThisMonth: number;
  /** False for the two categories already counted as CMV when the piece sells. */
  affectsResult: boolean;
}

export interface CreateExpenseInput {
  description: string;
  category: ExpenseCategory;
  amount: number;
  recurrence?: ExpenseRecurrence;
  competenceMonth?: string;
  startsOn?: string;
  endsOn?: string;
  recognitionMonths?: number;
  paidOn?: string | null;
  installments?: number;
  notes?: string;
}

export interface CapitalMovement {
  id: string;
  direction: CapitalDirection;
  amount: number;
  occurredOn: string;
  notes: string | null;
}

export interface CreateCapitalInput {
  direction: CapitalDirection;
  amount: number;
  occurredOn: string;
  notes?: string;
}

export interface MonthResult {
  salesProfit: number;
  expenses: number;
  ownerSalary: number;
  result: number;
  isLoss: boolean;
  /** No salary set: the result is pricing the owner's own work at zero. */
  ownerSalaryMissing: boolean;
}

/** Three independent figures. They deliberately do NOT add up to anything. */
export interface CapitalPosition {
  contributions: number;
  withdrawals: number;
  stillIn: number;
  inventoryAtCost: number;
  variantsWithoutCost: number;
  inventoryIsPartial: boolean;
}

/**
 * How far the month's numbers can be trusted.
 *
 * Named apart from the `CostCoverage` union above, which is the single flag the
 * profit engine returns; this is the whole picture the result screen needs to
 * say WHY it might be reading high.
 */
export interface MonthCostCoverage {
  status: CostCoverage;
  ordersConsidered: number;
  ordersMissingCost: number;
  variantsWithoutCost: number;
  variantsTotal: number;
  goodsPurchased: number;
  cogsRecorded: number;
}

export interface MonthFinance {
  month: string;
  result: MonthResult;
  capital: CapitalPosition;
  coverage: MonthCostCoverage;
  byCategory: { category: ExpenseCategory; amount: number; affectsResult: boolean }[];
  cashIn: number;
  cashOut: number;
}

// --- Cost rules -------------------------------------------------------------

export type CostRuleScope = 'STORE' | 'CATEGORY' | 'PRODUCT' | 'VARIANT';
export type CostRuleBasis = 'PER_UNIT' | 'PERCENT_OF_PRICE';

export interface CostRule {
  id: string;
  /** Also the grouping key: same name replaces, different names add up. */
  label: string;
  scope: CostRuleScope;
  categoryName: string | null;
  productId: string | null;
  variantId: string | null;
  basis: CostRuleBasis;
  value: number;
  startsOn: string | null;
  endsOn: string | null;
  priority: number;
  isActive: boolean;
  /**
   * Vazio = incide em toda venda. Com valores, o custo só entra quando a venda
   * casa — é o que deixa "taxa do Pix" e "comissão do Instagram" conviverem no
   * mesmo catálogo sem contaminar as vendas que não são delas.
   */
  paymentMethods: PaymentMethodKind[];
  channels: OrderChannel[];
  notes: string | null;
}

export interface CreateCostRuleInput {
  label: string;
  scope: CostRuleScope;
  categoryName?: string;
  productId?: string;
  variantId?: string;
  basis: CostRuleBasis;
  value: number;
  /** Vazio (ou omitido) = incide em toda venda. */
  paymentMethods?: PaymentMethodKind[];
  channels?: OrderChannel[];
  priority?: number;
  notes?: string;
}

// --- Ficha de preço --------------------------------------------------------

/**
 * Quanto cobrar por uma variação, e o que sobra em cada forma de pagamento.
 *
 * Espelha `PriceSheet` em apps/api. Toda a aritmética vem do servidor de
 * propósito: um preço sugerido calculado duas vezes, com duas fórmulas, é um
 * preço que uma hora vai divergir do lucro que o painel mostra depois.
 */

export interface PriceComposition {
  /** O custo da peça. Null é "não sei", e nunca zero. */
  unitCost: number | null;
  /** Regras PER_UNIT que incidem nesta venda, somadas. */
  fixedRules: number;
  /** Custos que são percentual do preço, em pontos (8 = 8%). */
  percentCost: number;
}

export interface PriceOutcome {
  price: number;
  discount: number;
  /** O que de fato entrou: preço menos desconto. */
  received: number;
  fee: number;
  commission: number;
  percentCost: number;
  fixedCost: number;
  /** O que sobra depois de tudo. Negativo é prejuízo, e aparece como tal. */
  net: number;
  /** Margem sobre o RECEBIDO. Null quando não entrou nada, ou sem custo cadastrado. */
  marginPercent: number | null;
  /** False quando o custo da peça não foi cadastrado. */
  costKnown: boolean;
}

export interface PriceSheetComponent {
  label: string;
  basis: CostRuleBasis;
  /** Reais por peça, ou pontos percentuais do preço. */
  value: number;
  /** Quanto isso dá em reais no preço de hoje. */
  amount: number;
  scope: CostRuleScope;
  /** True quando a regra só existe em certos meios de pagamento ou canais. */
  conditional: boolean;
}

export interface PriceSheetScenario {
  key: string;
  label: string;
  paymentMethod: PaymentMethodKind;
  installments: number | null;
  discountPercent: number;
  commissionPercent: number;
  feePercent: number;
  feeFixed: number;
  /** False quando não há regra de taxa cadastrada: a taxa entra como zero. */
  hasFeeRule: boolean;
  components: PriceSheetComponent[];
  composition: PriceComposition;
  current: PriceOutcome;
  /** A etiqueta que entrega a margem alvo. Null quando não existe preço possível. */
  suggestedPrice: number | null;
  suggested: PriceOutcome | null;
}

export interface PriceSheet {
  variantId: string;
  productId: string;
  productName: string;
  variantName: string | null;
  sku: string | null;
  imageUrl: string | null;
  categories: string[];
  price: number;
  costPrice: number | null;
  targetMarginPercent: number;
  channel: OrderChannel | null;
  scenarios: PriceSheetScenario[];
  definitions: Record<string, string>;
}
