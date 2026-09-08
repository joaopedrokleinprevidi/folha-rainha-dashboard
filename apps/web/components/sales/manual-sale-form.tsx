'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Loader2, Trash2, TriangleAlert } from 'lucide-react';
import { toast } from 'sonner';

import { createManualSale } from '@/app/(dashboard)/sales/new/actions';
import { ProductThumbnail } from '@/components/products/product-thumbnail';
import { MoneyField, parseMoney, parseMoneyOrZero } from '@/components/sales/money-field';
import { CustomerPicker, type CustomerSelection } from '@/components/sales/customer-picker';
import { SaleItemPicker } from '@/components/sales/sale-item-picker';
import {
  MANUAL_FULFILLMENT_STATUSES,
  MANUAL_PAYMENT_STATUSES,
  ChannelIcon,
  ORDER_CHANNEL_LABELS,
  ORDER_CHANNEL_VALUES,
  PAYMENT_METHOD_LABELS,
  PAYMENT_METHOD_VALUES,
  usesCardBrand,
  usesInstallments,
} from '@/components/sales/sale-options';
import {
  FULFILLMENT_STATUS_LABELS,
  PAYMENT_STATUS_LABELS,
} from '@/components/shared/status-badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { formatCurrency, formatNumber } from '@/lib/format';
import { cn } from '@/lib/utils';
import type {
  CreateManualSaleInput,
  FulfillmentStatus,
  InventoryRow,
  OrderChannel,
  PaymentMethodKind,
  PaymentStatus,
} from '@/types/api';

/**
 * Registering a sale that happened on Instagram, on WhatsApp or over the
 * counter.
 *
 * Two rules shape the whole screen:
 *
 * 1. THE SERVER PRICES THE SALE. Nothing here sends a total. The lines, the
 *    discount and the freight go up; the subtotal and the total that come back
 *    are the API's. The panel on the right says so out loud, because a number
 *    the operator sees and a number the ledger keeps must never silently
 *    disagree.
 * 2. STOCK IS CHECKED BEFORE THE SUBMIT, NOT AFTER. A sale that asks for more
 *    than the shelf holds is refused whole — every line, not just the bad one.
 *    Finding that out after typing eight items is the version of this screen
 *    nobody would use twice, so a short line says so the moment the quantity is
 *    typed. Unless the piece is being made to order, where stock is irrelevant.
 */

/**
 * One line per variation, always — `addLine` merges a repeat pick into the
 * existing line — so `variantId` is the line's identity as well as its React
 * key.
 */
interface LineDraft {
  variantId: string;
  productId: string;
  productName: string;
  variantName: string | null;
  sku: string | null;
  imageUrl: string | null;
  /** The catalog price, kept to show what was negotiated away from. */
  price: number;
  stock: number | null;
  stockManaged: boolean;
  quantity: string;
  unitPrice: string;
}

const DEFAULT_CHANNEL: OrderChannel = 'INSTAGRAM';
const DEFAULT_METHOD: PaymentMethodKind = 'PIX';
const DEFAULT_PAYMENT_STATUS: PaymentStatus = 'PAID';
const DEFAULT_FULFILLMENT_STATUS: FulfillmentStatus = 'DELIVERED';

interface ManualSaleFormProps {
  /**
   * "Agora" in the store's own timezone, as `AAAA-MM-DDTHH:mm`.
   *
   * It is computed on the server and handed down rather than read from the
   * browser clock: the two would disagree during hydration (the server renders
   * in UTC), and the store's clock is the right one anyway — an operator
   * travelling should still book the sale in the store's day.
   */
  defaultPlacedAt: string;
}

export function ManualSaleForm({ defaultPlacedAt }: ManualSaleFormProps) {
  const router = useRouter();

  const [channel, setChannel] = React.useState<OrderChannel>(DEFAULT_CHANNEL);
  const [placedAt, setPlacedAt] = React.useState(defaultPlacedAt);
  const [customer, setCustomer] = React.useState<CustomerSelection>({
    mode: 'existing',
    customer: null,
  });

  const [lines, setLines] = React.useState<LineDraft[]>([]);
  const [isOnDemand, setIsOnDemand] = React.useState(false);

  const [discount, setDiscount] = React.useState('');
  const [shipping, setShipping] = React.useState('');
  const [couponCode, setCouponCode] = React.useState('');

  const [paymentMethodKind, setPaymentMethodKind] =
    React.useState<PaymentMethodKind>(DEFAULT_METHOD);
  const [cardBrand, setCardBrand] = React.useState('');
  const [installments, setInstallments] = React.useState('');
  const [feeOverride, setFeeOverride] = React.useState('');
  const [paymentStatus, setPaymentStatus] = React.useState<PaymentStatus>(
    DEFAULT_PAYMENT_STATUS,
  );
  const [fulfillmentStatus, setFulfillmentStatus] = React.useState<FulfillmentStatus>(
    DEFAULT_FULFILLMENT_STATUS,
  );

  const [notes, setNotes] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);
  const [submitted, setSubmitted] = React.useState(false);
  const [pending, startTransition] = React.useTransition();

  const addedVariantIds = React.useMemo(
    () => new Set(lines.map((line) => line.variantId)),
    [lines],
  );

  const subtotal = lines.reduce((sum, line) => sum + (lineTotal(line) ?? 0), 0);
  const discountValue = parseMoneyOrZero(discount);
  const shippingValue = parseMoneyOrZero(shipping);
  const total =
    round2(subtotal) - (discountValue ?? 0) + (shippingValue ?? 0);

  const shortages = isOnDemand
    ? []
    : lines
        .map((line) => ({ line, missing: shortBy(line) }))
        .filter((entry): entry is { line: LineDraft; missing: number } => entry.missing !== null);

  /**
   * Picking a variation that is already on the sale bumps its quantity instead
   * of opening a second line. The API aggregates consumption per variation
   * anyway, so two lines of the same piece would only produce a stock warning
   * that neither line looks responsible for.
   */
  function addLine(row: InventoryRow): void {
    setError(null);

    if (addedVariantIds.has(row.variantId)) {
      toast.info('Item já estava no lançamento — quantidade aumentada.');
      setLines((current) =>
        current.map((line) =>
          line.variantId === row.variantId
            ? { ...line, quantity: String((parseQuantity(line.quantity) ?? 0) + 1) }
            : line,
        ),
      );
      return;
    }

    setLines((current) => [
      ...current,
      {
        variantId: row.variantId,
        productId: row.productId,
        productName: row.productName,
        variantName: row.variantName,
        sku: row.sku,
        imageUrl: row.imageUrl,
        price: row.price,
        stock: row.stock,
        stockManaged: row.stockManaged,
        quantity: '1',
        // Pre-filled, never forced: an Instagram sale is exactly where a price
        // gets negotiated.
        unitPrice: row.price.toFixed(2).replace('.', ','),
      },
    ]);
  }

  function editLine(variantId: string, patch: Partial<LineDraft>): void {
    setLines((current) =>
      current.map((line) => (line.variantId === variantId ? { ...line, ...patch } : line)),
    );
  }

  function removeLine(variantId: string): void {
    setLines((current) => current.filter((line) => line.variantId !== variantId));
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    setSubmitted(true);

    const problem = validate();
    if (problem) {
      setError(problem);
      toast.error(problem);
      return;
    }

    setError(null);

    const input: CreateManualSaleInput = {
      placedAt: toIsoInstant(placedAt),
      channel,
      customerId: customer.mode === 'existing' ? customer.customer?.id : undefined,
      customer:
        customer.mode === 'new'
          ? {
              name: customer.name.trim(),
              email: customer.email.trim() === '' ? null : customer.email.trim(),
              phone: customer.phone.trim() === '' ? null : customer.phone.trim(),
            }
          : undefined,
      items: lines.map((line) => ({
        variantId: line.variantId,
        quantity: parseQuantity(line.quantity) ?? 0,
        unitPrice: parseMoney(line.unitPrice) ?? 0,
      })),
      discount: discountValue ?? 0,
      shipping: shippingValue ?? 0,
      paymentMethodKind,
      // Cleared rather than left behind when the method stops being a card:
      // a "Visa" on a Pix sale would be matched by the fee rules.
      cardBrand: usesCardBrand(paymentMethodKind) && cardBrand.trim() !== '' ? cardBrand.trim() : null,
      installments: usesInstallments(paymentMethodKind) ? parseQuantity(installments) : null,
      feeOverride: feeOverride.trim() === '' ? null : parseMoney(feeOverride),
      isOnDemand,
      notes: notes.trim() === '' ? null : notes.trim(),
      couponCode: couponCode.trim() === '' ? undefined : couponCode.trim(),
      paymentStatus,
      fulfillmentStatus,
    };

    startTransition(async () => {
      const result = await createManualSale(input);

      if (!result.ok) {
        setError(result.message);
        toast.error(result.message);
        return;
      }

      if (result.warning) {
        // Long-lived on purpose: it names pieces whose stock has to be fixed by
        // hand on the platform, and it is gone from the screen after the push.
        toast.warning(result.warning, { duration: 15000 });
      } else {
        toast.success(`Lançamento #${result.number} registrado.`);
      }
      router.push(`/orders/${result.orderId}`);
    });
  }

  /** Mirrors what the API refuses, so the operator hears it without a round trip. */
  function validate(): string | null {
    if (lines.length === 0) return 'Adicione ao menos um item à venda.';

    for (const line of lines) {
      const quantity = parseQuantity(line.quantity);
      if (quantity === null || quantity < 1) {
        return `Informe uma quantidade inteira e maior que zero para "${line.productName}".`;
      }
      if (parseMoney(line.unitPrice) === null) {
        return `Informe um preço unitário válido para "${line.productName}".`;
      }
    }

    if (discountValue === null) return 'Informe um desconto válido.';
    if (shippingValue === null) return 'Informe um frete válido.';
    if (feeOverride.trim() !== '' && parseMoney(feeOverride) === null) {
      return 'Informe uma taxa específica válida.';
    }
    if (discountValue > round2(subtotal)) {
      return `O desconto (${formatCurrency(discountValue)}) não pode ser maior que o subtotal da venda (${formatCurrency(subtotal)}).`;
    }

    if (customer.mode === 'existing' && !customer.customer) {
      return 'Escolha um cliente cadastrado, cadastre um novo ou marque "Sem cliente".';
    }
    if (customer.mode === 'new' && customer.name.trim() === '') {
      return 'Informe o nome do novo cliente.';
    }

    if (usesInstallments(paymentMethodKind) && installments.trim() !== '') {
      const parsed = parseQuantity(installments);
      if (parsed === null || parsed < 1) return 'Informe um número inteiro de parcelas.';
    }

    if (shortages.length > 0) {
      const first = shortages[0];
      return shortages.length === 1
        ? `Estoque insuficiente para "${first.line.productName}": faltam ${formatNumber(first.missing)} ${first.missing === 1 ? 'unidade' : 'unidades'}. Ajuste a quantidade ou marque o pedido como feito sob demanda.`
        : `${formatNumber(shortages.length)} itens estão sem estoque suficiente. Ajuste as quantidades ou marque o pedido como feito sob demanda.`;
    }

    return null;
  }

  return (
    <form onSubmit={handleSubmit} noValidate>
      <div className="grid gap-6 *:min-w-0 lg:grid-cols-[minmax(0,1fr)_21rem] lg:items-start">
        <div className="space-y-6">
          {/* --- The sale itself ------------------------------------------- */}
          <Card>
            <CardHeader>
              <CardTitle>A venda</CardTitle>
              <CardDescription>
                Onde ela aconteceu, quando e para quem. O canal é o que separa este lançamento das
                vendas da loja online nos relatórios.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
              <div className="grid gap-4 *:min-w-0 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="sale-channel">Canal</Label>
                  <Select
                    value={channel}
                    onValueChange={(value) => setChannel(value as OrderChannel)}
                    disabled={pending}
                  >
                    <SelectTrigger id="sale-channel" className="w-full">
                      <ChannelIcon channel={channel} className="size-4" />
                      <SelectValue className="min-w-0 truncate" />
                    </SelectTrigger>
                    <SelectContent>
                      {ORDER_CHANNEL_VALUES.map((value) => (
                        <SelectItem key={value} value={value}>
                          {ORDER_CHANNEL_LABELS[value]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="sale-placed-at">Data e hora</Label>
                  <Input
                    id="sale-placed-at"
                    type="datetime-local"
                    value={placedAt}
                    onChange={(event) => setPlacedAt(event.target.value)}
                    disabled={pending}
                    className="tabular"
                  />
                  <p className="text-xs text-muted-foreground">
                    Em branco, vale o momento do cadastro.
                  </p>
                </div>
              </div>

              {/* A group heading rather than a <Label>: the picker is three
                  controls behind a tab strip, so there is no single field for
                  a `for` attribute to point at. */}
              <div className="space-y-2" role="group" aria-labelledby="sale-customer-label">
                <p id="sale-customer-label" className="text-sm leading-none font-medium">
                  Cliente
                </p>
                <CustomerPicker
                  onChange={setCustomer}
                  invalid={submitted && !customerIsValid(customer)}
                  disabled={pending}
                />
              </div>
            </CardContent>
          </Card>

          {/* --- Items ----------------------------------------------------- */}
          <Card>
            <CardHeader>
              <CardTitle>Itens</CardTitle>
              <CardDescription>
                O preço vem do catálogo, mas pode ser alterado — foi ele que foi combinado com o
                cliente.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
              <SaleItemPicker
                onPick={addLine}
                addedVariantIds={addedVariantIds}
                disabled={pending}
              />

              {lines.length > 0 ? (
                <ul className="divide-y rounded-lg border">
                  {lines.map((line) => {
                    const missing = isOnDemand ? null : shortBy(line);
                    const itemTotal = lineTotal(line);

                    return (
                      <li key={line.variantId} className="space-y-3 p-3">
                        <div className="flex items-start gap-3">
                          <ProductThumbnail
                            src={line.imageUrl}
                            alt=""
                            className="size-10"
                            iconClassName="size-4"
                          />
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-medium text-foreground">
                              {line.productName}
                            </p>
                            <p className="truncate text-xs text-muted-foreground">
                              {line.variantName ?? 'Variação única'}
                              {line.sku ? ` · ${line.sku}` : ''}
                              {' · '}
                              {line.stockManaged && line.stock !== null
                                ? `${formatNumber(line.stock)} em estoque`
                                : 'sem controle de estoque'}
                            </p>
                          </div>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            onClick={() => removeLine(line.variantId)}
                            disabled={pending}
                            aria-label={`Remover ${line.productName}`}
                            className="shrink-0 text-muted-foreground hover:text-destructive"
                          >
                            <Trash2 />
                          </Button>
                        </div>

                        <div className="flex flex-wrap items-end gap-3">
                          <div className="w-20 space-y-1.5">
                            <Label htmlFor={`qty-${line.variantId}`} className="text-xs">
                              Qtd.
                            </Label>
                            <Input
                              id={`qty-${line.variantId}`}
                              value={line.quantity}
                              onChange={(event) =>
                                editLine(line.variantId, { quantity: event.target.value })
                              }
                              inputMode="numeric"
                              autoComplete="off"
                              disabled={pending}
                              aria-invalid={missing !== null}
                              className="tabular h-8"
                            />
                          </div>

                          <MoneyField
                            id={`price-${line.variantId}`}
                            label="Preço unit."
                            value={line.unitPrice}
                            onChange={(value) => editLine(line.variantId, { unitPrice: value })}
                            disabled={pending}
                            className="w-32 space-y-1.5 [&_label]:text-xs"
                            inputClassName="h-8"
                          />

                          <div className="ml-auto text-right">
                            <p className="text-xs text-muted-foreground">Total do item</p>
                            <p className="tabular text-sm font-medium text-foreground">
                              {itemTotal === null ? '—' : formatCurrency(itemTotal)}
                            </p>
                          </div>
                        </div>

                        {missing !== null ? (
                          <p
                            className="flex items-start gap-2 rounded-md bg-destructive/10 px-2.5 py-2 text-xs text-destructive"
                            role="alert"
                          >
                            <TriangleAlert className="mt-px size-3.5 shrink-0" aria-hidden />
                            <span>
                              Estoque insuficiente: há {formatNumber(line.stock ?? 0)} e o
                              lançamento pede {formatNumber(parseQuantity(line.quantity) ?? 0)}.
                              Faltam {formatNumber(missing)}{' '}
                              {missing === 1 ? 'unidade' : 'unidades'}.
                            </span>
                          </p>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="rounded-lg border border-dashed px-3 py-6 text-center text-sm text-muted-foreground">
                  Nenhum item ainda. Busque acima para adicionar o primeiro.
                </p>
              )}

              <div className="flex items-start gap-3 rounded-lg border bg-secondary/30 px-3 py-3">
                <OnDemandSwitch
                  checked={isOnDemand}
                  onChange={setIsOnDemand}
                  disabled={pending}
                />
                <div className="min-w-0">
                  <p className="text-sm font-medium text-foreground">Pedido feito sob demanda</p>
                  <p className="text-xs text-muted-foreground">
                    A peça foi produzida para este pedido, então o estoque não é alterado.
                  </p>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* --- Money ------------------------------------------------------ */}
          <Card>
            <CardHeader>
              <CardTitle>Descontos e frete</CardTitle>
              <CardDescription>
                O desconto não pode passar do subtotal dos itens.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="grid gap-4 *:min-w-0 sm:grid-cols-3">
                <MoneyField
                  id="sale-discount"
                  label="Desconto"
                  value={discount}
                  onChange={setDiscount}
                  disabled={pending}
                  invalid={submitted && discountValue === null}
                />
                <MoneyField
                  id="sale-shipping"
                  label="Frete"
                  value={shipping}
                  onChange={setShipping}
                  disabled={pending}
                  invalid={submitted && shippingValue === null}
                />
                <div className="space-y-2">
                  <Label htmlFor="sale-coupon">Cupom</Label>
                  <Input
                    id="sale-coupon"
                    value={couponCode}
                    onChange={(event) => setCouponCode(event.target.value)}
                    placeholder="opcional"
                    maxLength={80}
                    autoComplete="off"
                    disabled={pending}
                    className="uppercase"
                  />
                  <p className="text-xs text-muted-foreground">
                    Se o código for de um parceiro, a comissão é calculada sozinha.
                  </p>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* --- Payment ---------------------------------------------------- */}
          <Card>
            <CardHeader>
              <CardTitle>Pagamento</CardTitle>
              <CardDescription>
                O meio de pagamento é o que decide qual regra de taxa se aplica a esta venda.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
              <div className="grid gap-4 *:min-w-0 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="sale-method">Meio de pagamento</Label>
                  <Select
                    value={paymentMethodKind}
                    onValueChange={(value) => setPaymentMethodKind(value as PaymentMethodKind)}
                    disabled={pending}
                  >
                    <SelectTrigger id="sale-method" className="w-full">
                      <SelectValue className="min-w-0 truncate" />
                    </SelectTrigger>
                    <SelectContent>
                      {PAYMENT_METHOD_VALUES.map((value) => (
                        <SelectItem key={value} value={value}>
                          {PAYMENT_METHOD_LABELS[value]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                {usesCardBrand(paymentMethodKind) ? (
                  <div className="space-y-2">
                    <Label htmlFor="sale-card-brand">Bandeira</Label>
                    <Input
                      id="sale-card-brand"
                      value={cardBrand}
                      onChange={(event) => setCardBrand(event.target.value)}
                      placeholder="Visa, Mastercard, Elo…"
                      maxLength={60}
                      autoComplete="off"
                      disabled={pending}
                    />
                  </div>
                ) : null}

                {usesInstallments(paymentMethodKind) ? (
                  <div className="space-y-2">
                    <Label htmlFor="sale-installments">Parcelas</Label>
                    <Input
                      id="sale-installments"
                      value={installments}
                      onChange={(event) => setInstallments(event.target.value)}
                      inputMode="numeric"
                      placeholder="1"
                      autoComplete="off"
                      disabled={pending}
                      className="tabular"
                    />
                  </div>
                ) : null}

                <div className="space-y-2">
                  <Label htmlFor="sale-payment-status">Situação do pagamento</Label>
                  <Select
                    value={paymentStatus}
                    onValueChange={(value) => setPaymentStatus(value as PaymentStatus)}
                    disabled={pending}
                  >
                    <SelectTrigger id="sale-payment-status" className="w-full">
                      <SelectValue className="min-w-0 truncate" />
                    </SelectTrigger>
                    <SelectContent>
                      {MANUAL_PAYMENT_STATUSES.map((value) => (
                        <SelectItem key={value} value={value}>
                          {PAYMENT_STATUS_LABELS[value]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <p className="text-xs text-muted-foreground">
                    Só as vendas pagas entram no faturamento.
                  </p>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="sale-fulfillment-status">Situação do envio</Label>
                  <Select
                    value={fulfillmentStatus}
                    onValueChange={(value) => setFulfillmentStatus(value as FulfillmentStatus)}
                    disabled={pending}
                  >
                    <SelectTrigger id="sale-fulfillment-status" className="w-full">
                      <SelectValue className="min-w-0 truncate" />
                    </SelectTrigger>
                    <SelectContent>
                      {MANUAL_FULFILLMENT_STATUSES.map((value) => (
                        <SelectItem key={value} value={value}>
                          {FULFILLMENT_STATUS_LABELS[value]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <p className="text-xs text-muted-foreground">
                    Se ainda vai ser embalada, deixe como não embalado: a lista de separação usa
                    isso.
                  </p>
                </div>
              </div>

              <MoneyField
                id="sale-fee-override"
                label="Taxa específica deste lançamento"
                value={feeOverride}
                onChange={setFeeOverride}
                disabled={pending}
                invalid={submitted && feeOverride.trim() !== '' && parseMoney(feeOverride) === null}
                placeholder="deixe em branco para usar as regras"
                hint="Substitui as regras de taxa apenas nesta venda — use quando a maquininha cobrou algo fora do combinado."
                className="max-w-sm"
              />
            </CardContent>
          </Card>

          {/* --- Notes ------------------------------------------------------ */}
          <Card>
            <CardHeader>
              <CardTitle>Observações</CardTitle>
              <CardDescription>
                O que você vai querer lembrar sobre esta venda daqui a três meses.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <textarea
                id="sale-notes"
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                rows={4}
                maxLength={5000}
                disabled={pending}
                aria-label="Observações"
                placeholder="Combinado pelo direct, entrega marcada para sexta…"
                className="flex w-full min-w-0 rounded-md border border-input bg-card px-3 py-2 text-sm shadow-xs outline-none transition-[color,box-shadow] placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50"
              />
            </CardContent>
          </Card>
        </div>

        {/* --- Running summary ---------------------------------------------- */}
        <Card className="gap-4 py-5 lg:sticky lg:top-6">
          <CardHeader className="px-5">
            <CardTitle>Resumo</CardTitle>
            <CardDescription>
              Prévia: quem calcula os valores definitivos é o servidor, ao salvar.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 px-5">
            <dl className="space-y-2.5 text-sm">
              <SummaryRow
                label={`Subtotal (${formatNumber(lines.length)} ${lines.length === 1 ? 'item' : 'itens'})`}
                value={formatCurrency(round2(subtotal))}
              />
              <SummaryRow
                label="Desconto"
                value={
                  discountValue === null ? '—' : formatCurrency(discountValue > 0 ? -discountValue : 0)
                }
                className={cn((discountValue ?? 0) > 0 && 'text-destructive')}
              />
              <SummaryRow
                label="Frete"
                value={shippingValue === null ? '—' : formatCurrency(shippingValue)}
              />
              <div className="flex items-baseline justify-between gap-4 border-t pt-3">
                <dt className="text-sm font-medium text-foreground">Total</dt>
                <dd className="tabular font-display text-xl text-foreground">
                  {discountValue === null || shippingValue === null
                    ? '—'
                    : formatCurrency(round2(total))}
                </dd>
              </div>
            </dl>

            {isOnDemand ? (
              <p className="rounded-md border border-dashed px-2.5 py-2 text-xs text-muted-foreground">
                Sob demanda: nenhuma unidade sai do estoque.
              </p>
            ) : null}

            {error ? (
              <p
                className="flex items-start gap-2 rounded-md bg-destructive/10 px-2.5 py-2 text-sm text-destructive"
                role="alert"
              >
                <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
                {error}
              </p>
            ) : null}

            <div className="space-y-2">
              <Button type="submit" className="w-full" disabled={pending}>
                {pending ? <Loader2 className="animate-spin" aria-hidden /> : null}
                Registrar lançamento
              </Button>
              <Button asChild variant="ghost" className="w-full">
                <Link href="/sales">Cancelar</Link>
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    </form>
  );
}

// --- Small pieces -----------------------------------------------------------

function SummaryRow({
  label,
  value,
  className,
}: {
  label: string;
  value: string;
  className?: string;
}) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <dt className="min-w-0 truncate text-muted-foreground">{label}</dt>
      <dd className={cn('tabular shrink-0 text-foreground', className)}>{value}</dd>
    </div>
  );
}

/**
 * There is no Switch in `@/components/ui`, and this is the only screen that
 * needs one — so it stays here rather than becoming a shared primitive on the
 * strength of a single use. `role="switch"` plus `aria-checked` is what makes
 * a button announce itself correctly.
 */
function OnDemandSwitch({
  checked,
  onChange,
  disabled,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label="Pedido feito sob demanda"
      onClick={() => onChange(!checked)}
      disabled={disabled}
      className={cn(
        'relative mt-0.5 inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50',
        checked ? 'bg-primary' : 'bg-muted-foreground/35',
      )}
    >
      <span
        className={cn(
          'block size-4 rounded-full bg-card shadow-xs transition-transform',
          checked ? 'translate-x-4.5' : 'translate-x-0.5',
        )}
      />
    </button>
  );
}

// --- Pure helpers -----------------------------------------------------------

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/** Quantities and instalments: whole numbers or nothing. */
function parseQuantity(input: string): number | null {
  const trimmed = input.trim();
  if (trimmed === '' || !/^\d+$/.test(trimmed)) return null;
  const value = Number(trimmed);
  return Number.isSafeInteger(value) ? value : null;
}

function lineTotal(line: LineDraft): number | null {
  const quantity = parseQuantity(line.quantity);
  const unitPrice = parseMoney(line.unitPrice);
  if (quantity === null || unitPrice === null) return null;
  return round2(quantity * unitPrice);
}

/**
 * How many units this line is short by, or null when stock does not apply —
 * a variation the store does not track cannot run out.
 */
function shortBy(line: LineDraft): number | null {
  if (!line.stockManaged || line.stock === null) return null;
  const quantity = parseQuantity(line.quantity);
  if (quantity === null) return null;
  return quantity > line.stock ? quantity - line.stock : null;
}

function customerIsValid(selection: CustomerSelection): boolean {
  if (selection.mode === 'existing') return selection.customer !== null;
  if (selection.mode === 'new') return selection.name.trim() !== '';
  return true;
}

/**
 * `<input type="datetime-local">` speaks local wall-clock with no zone, so the
 * browser's own offset is what turns it back into an instant. Cleared, the
 * field sends nothing and the API stamps its own "agora".
 */
function toIsoInstant(local: string): string | undefined {
  if (local.trim() === '') return undefined;
  const parsed = new Date(local);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed.toISOString();
}
