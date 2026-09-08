'use client';

import * as React from 'react';
import { Loader2, Plus, Trash2, TriangleAlert } from 'lucide-react';
import { toast } from 'sonner';

import { createAdjustment, deleteAdjustment } from '@/app/(dashboard)/sales/actions';
import { MoneyField, parseMoney } from '@/components/sales/money-field';
import {
  ADJUSTMENT_KIND_HINTS,
  ADJUSTMENT_KIND_LABELS,
  ADJUSTMENT_KIND_VALUES,
  AdjustmentKindBadge,
} from '@/components/sales/sale-options';
import { Button } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { formatCurrency, formatDate } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { AdjustmentKind, OrderAdjustmentDto, OrderItemDto } from '@/types/api';

/**
 * The money a sale really cost, beyond what the platform reported.
 *
 * A reprint, a courier that charged extra, a package sent twice: none of that
 * exists in any storefront API, and without somewhere to write it down the
 * money simply vanishes from the profit figure. Recording it here puts it back
 * — `netAdjustments()` in the profit engine is what reads it, and the sign
 * convention lives there and nowhere else.
 *
 * Mount it on the order detail screen, below `OrderItemsPanel`, inside the same
 * left column:
 *
 *   <OrderAdjustments
 *     orderId={order.id}
 *     adjustments={order.adjustments}
 *     products={toAdjustmentProductOptions(order.items)}
 *   />
 */

/** What the optional product picker offers. */
export interface AdjustmentProductOption {
  productId: string;
  name: string;
  variantId?: string | null;
  variantName?: string | null;
  sku?: string | null;
}

interface OrderAdjustmentsProps {
  orderId: string;
  adjustments: OrderAdjustmentDto[];
  /** Usually the order's own items. Absent hides the picker entirely. */
  products?: AdjustmentProductOption[];
}

/**
 * The order's items as picker options.
 *
 * `OrderItemDto` carries no `variantId`, so a cost recorded from here links to
 * the product and not to the exact variation — enough for the product screen to
 * answer "what does this piece keep costing us", which is the point of the
 * link. Adding `variantId` to the item shape would sharpen it later without
 * changing anything else here.
 */
export function toAdjustmentProductOptions(
  items: OrderItemDto[],
): AdjustmentProductOption[] {
  const seen = new Set<string>();
  const options: AdjustmentProductOption[] = [];

  for (const item of items) {
    if (!item.productId || seen.has(item.productId)) continue;
    seen.add(item.productId);
    options.push({
      productId: item.productId,
      name: item.name,
      variantName: item.variantName,
      sku: item.sku,
    });
  }

  return options;
}

const NO_PRODUCT = 'none';
const DEFAULT_KIND: AdjustmentKind = 'EXTRA_COST';
/** A shared empty array, so the default does not change identity per render. */
const NO_PRODUCTS: AdjustmentProductOption[] = [];

export function OrderAdjustments({
  orderId,
  adjustments,
  products = NO_PRODUCTS,
}: OrderAdjustmentsProps) {
  const [adding, setAdding] = React.useState(false);
  const [confirming, setConfirming] = React.useState<OrderAdjustmentDto | null>(null);

  const [kind, setKind] = React.useState<AdjustmentKind>(DEFAULT_KIND);
  const [description, setDescription] = React.useState('');
  const [amount, setAmount] = React.useState('');
  const [productKey, setProductKey] = React.useState<string>(NO_PRODUCT);
  const [error, setError] = React.useState<string | null>(null);
  const [pending, startTransition] = React.useTransition();

  // `signedAmount` already carries the direction the profit engine gave it:
  // positive took money away, negative gave it back. Summing it is the only
  // arithmetic this screen is allowed to do with adjustments.
  const netEffect = adjustments.reduce((sum, entry) => sum + entry.signedAmount, 0);

  const options = React.useMemo(() => {
    const map = new Map<string, AdjustmentProductOption>();
    for (const option of products) {
      map.set(optionKey(option), option);
    }
    return map;
  }, [products]);

  function resetForm(): void {
    setKind(DEFAULT_KIND);
    setDescription('');
    setAmount('');
    setProductKey(NO_PRODUCT);
    setError(null);
  }

  function openDialog(open: boolean): void {
    setAdding(open);
    if (!open) resetForm();
  }

  function handleCreate(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault();

    const trimmed = description.trim();
    if (trimmed === '') {
      setError('Descreva o lançamento.');
      return;
    }

    const value = parseMoney(amount);
    if (value === null || value <= 0) {
      setError('Informe um valor maior que zero.');
      return;
    }

    const option = options.get(productKey);
    setError(null);

    startTransition(async () => {
      const result = await createAdjustment(orderId, {
        kind,
        description: trimmed,
        // Always positive. The kind is the sign, and negating it here would
        // give that convention a second home.
        amount: value,
        productId: option?.productId,
        variantId: option?.variantId ?? undefined,
      });

      if (!result.ok) {
        setError(result.message);
        toast.error(result.message);
        return;
      }

      toast.success('Ajuste registrado.');
      openDialog(false);
    });
  }

  function handleDelete(entry: OrderAdjustmentDto): void {
    startTransition(async () => {
      const result = await deleteAdjustment(entry.id, orderId, entry.productId);

      if (!result.ok) {
        toast.error(result.message);
        return;
      }

      toast.success('Ajuste excluído.');
      setConfirming(null);
    });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Ajustes desta venda</CardTitle>
        <CardDescription>
          Custos inesperados desta venda que a plataforma não registra — eles entram no cálculo do
          lucro.
        </CardDescription>
        <CardAction>
          <Button type="button" variant="outline" size="sm" onClick={() => openDialog(true)}>
            <Plus />
            Adicionar ajuste
          </Button>
        </CardAction>
      </CardHeader>

      <CardContent className="space-y-4">
        {adjustments.length === 0 ? (
          <p className="rounded-lg border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">
            Nenhum ajuste. Registre aqui a reimpressão, o frete pago duas vezes ou a taxa avulsa que
            esta venda custou.
          </p>
        ) : (
          <>
            <ul className="divide-y rounded-lg border">
              {adjustments.map((entry) => {
                const option = optionLabel(entry);

                return (
                  <li key={entry.id} className="flex items-start gap-3 p-3">
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <AdjustmentKindBadge kind={entry.kind} />
                        <span className="tabular text-xs text-muted-foreground">
                          {formatDate(entry.createdAt)}
                        </span>
                      </div>
                      <p className="text-sm wrap-break-word text-foreground">{entry.description}</p>
                      {option ? (
                        <p className="truncate text-xs text-muted-foreground">{option}</p>
                      ) : null}
                    </div>

                    <div className="shrink-0 text-right">
                      <p
                        className={cn(
                          'tabular text-sm font-medium',
                          entry.signedAmount > 0 ? 'text-destructive' : 'text-success',
                        )}
                      >
                        {signedLabel(entry.signedAmount)}
                      </p>
                    </div>

                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => setConfirming(entry)}
                      disabled={pending}
                      aria-label={`Excluir ajuste: ${entry.description}`}
                      className="shrink-0 text-muted-foreground hover:text-destructive"
                    >
                      <Trash2 />
                    </Button>
                  </li>
                );
              })}
            </ul>

            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-t pt-3">
              <div className="min-w-0">
                <p className="text-sm font-medium text-foreground">Efeito no lucro</p>
                <p className="text-xs text-muted-foreground">
                  Custos, taxas e descontos reduzem o lucro; receitas extras aumentam.
                </p>
              </div>
              <p
                className={cn(
                  'tabular font-display text-lg',
                  netEffect > 0 ? 'text-destructive' : netEffect < 0 ? 'text-success' : 'text-foreground',
                )}
              >
                {signedLabel(netEffect)}
              </p>
            </div>
          </>
        )}
      </CardContent>

      {/* --- Add ------------------------------------------------------------ */}
      <Dialog open={adding} onOpenChange={openDialog}>
        <DialogContent>
          <form onSubmit={handleCreate} className="space-y-5" noValidate>
            <DialogHeader>
              <DialogTitle>Adicionar ajuste</DialogTitle>
              <DialogDescription>
                O que esta venda custou (ou rendeu) a mais do que o pedido mostra.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-2">
              <Label htmlFor="adjustment-kind">Tipo</Label>
              <Select
                value={kind}
                onValueChange={(value) => setKind(value as AdjustmentKind)}
                disabled={pending}
              >
                <SelectTrigger id="adjustment-kind" className="w-full">
                  <SelectValue className="min-w-0 truncate" />
                </SelectTrigger>
                <SelectContent>
                  {ADJUSTMENT_KIND_VALUES.map((value) => (
                    <SelectItem key={value} value={value}>
                      {ADJUSTMENT_KIND_LABELS[value]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">{ADJUSTMENT_KIND_HINTS[kind]}</p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="adjustment-description">Descrição</Label>
              <Input
                id="adjustment-description"
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                placeholder="Reimpressão da estampa"
                maxLength={300}
                autoComplete="off"
                disabled={pending}
                aria-invalid={error !== null && description.trim() === ''}
              />
            </div>

            <MoneyField
              id="adjustment-amount"
              label="Valor"
              value={amount}
              onChange={setAmount}
              disabled={pending}
              invalid={error !== null && (parseMoney(amount) ?? 0) <= 0}
              hint="Sempre positivo — é o tipo que diz se o dinheiro saiu ou entrou."
            />

            {products.length > 0 ? (
              <div className="space-y-2">
                <Label htmlFor="adjustment-product">Produto</Label>
                <Select value={productKey} onValueChange={setProductKey} disabled={pending}>
                  <SelectTrigger id="adjustment-product" className="w-full">
                    <SelectValue className="min-w-0 truncate" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NO_PRODUCT}>Nenhum produto específico</SelectItem>
                    {products.map((option) => (
                      <SelectItem key={optionKey(option)} value={optionKey(option)}>
                        {productLabel(option)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground">
                  Ligar o custo a um produto é o que transforma “perdemos dinheiro” em “esta peça
                  custa caro toda vez”.
                </p>
              </div>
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

            <DialogFooter>
              <Button
                type="button"
                variant="ghost"
                onClick={() => openDialog(false)}
                disabled={pending}
              >
                Cancelar
              </Button>
              <Button type="submit" disabled={pending}>
                {pending ? <Loader2 className="animate-spin" aria-hidden /> : null}
                Salvar ajuste
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* --- Delete --------------------------------------------------------- */}
      <Dialog
        open={confirming !== null}
        onOpenChange={(open) => {
          if (!open) setConfirming(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Excluir ajuste</DialogTitle>
            <DialogDescription>
              {confirming
                ? `"${confirming.description}" (${formatCurrency(confirming.amount)}) deixa de contar no lucro desta venda. Não dá para desfazer.`
                : null}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              onClick={() => setConfirming(null)}
              disabled={pending}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => confirming && handleDelete(confirming)}
              disabled={pending}
            >
              {pending ? <Loader2 className="animate-spin" aria-hidden /> : null}
              Excluir
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

// --- Pure helpers -----------------------------------------------------------

function optionKey(option: AdjustmentProductOption): string {
  return `${option.productId}::${option.variantId ?? ''}`;
}

function productLabel(option: AdjustmentProductOption): string {
  const parts = [option.name];
  if (option.variantName) parts.push(option.variantName);
  if (option.sku) parts.push(option.sku);
  return parts.join(' · ');
}

function optionLabel(entry: OrderAdjustmentDto): string | null {
  if (!entry.productName) return null;
  const parts = [entry.productName];
  if (entry.variantName) parts.push(entry.variantName);
  if (entry.sku) parts.push(entry.sku);
  return parts.join(' · ');
}

/**
 * What the amount does to the profit, spelled with its sign.
 *
 * `signedAmount` is positive when the money left, so the figure the operator
 * reads is its negative: a R$ 20 cost shows as −R$ 20,00 in red, and R$ 20 of
 * extra income shows as +R$ 20,00 in green.
 */
function signedLabel(signedAmount: number): string {
  const effect = -signedAmount;
  const formatted = formatCurrency(Math.abs(effect));
  if (effect > 0) return `+${formatted}`;
  if (effect < 0) return `−${formatted}`;
  return formatted;
}
