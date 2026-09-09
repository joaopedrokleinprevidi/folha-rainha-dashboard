'use client';

import * as React from 'react';
import { Loader2, Pencil, TriangleAlert } from 'lucide-react';
import { toast } from 'sonner';

import { updateVariant } from '@/app/(dashboard)/products/actions';
import { SetProductPriceDialog } from '@/components/products/set-product-price-dialog';
import { StockLevelBadge } from '@/components/shared/status-badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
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
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { formatCurrency, formatNumber } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { ProductVariantDto, UpdateVariantInput } from '@/types/api';

// --- Number parsing --------------------------------------------------------

type ParsedMoney = { ok: true; value: number | null } | { ok: false };

/** Accepts both "89,90" (what a Brazilian types) and "89.90" (what a paste gives). */
function parseMoneyInput(raw: string): ParsedMoney {
  const trimmed = raw.trim();
  if (trimmed === '') return { ok: true, value: null };

  const normalized = trimmed.includes(',')
    ? trimmed.replace(/\./g, '').replace(',', '.')
    : trimmed;
  const value = Number(normalized);
  if (!Number.isFinite(value) || value < 0) return { ok: false };

  return { ok: true, value: Math.round(value * 100) / 100 };
}

function moneyToInput(value: number | null): string {
  return value === null ? '' : value.toFixed(2).replace('.', ',');
}

function marginOf(price: number, costPrice: number | null): number | null {
  if (costPrice === null || price <= 0) return null;
  return (price - costPrice) / price;
}

function formatMargin(margin: number | null): string {
  if (margin === null) return '—';
  return `${(margin * 100).toFixed(1).replace('.', ',')}%`;
}

function variantLabel(variant: ProductVariantDto, index: number): string {
  if (variant.name) return variant.name;
  const attributes = variant.attributes ? Object.values(variant.attributes).filter(Boolean) : [];
  if (attributes.length > 0) return attributes.join(' · ');
  return `Variação ${index + 1}`;
}

// --- Table -----------------------------------------------------------------

interface ProductVariantsTableProps {
  productId: string;
  productName: string;
  variants: ProductVariantDto[];
}

export function ProductVariantsTable({
  productId,
  productName,
  variants,
}: ProductVariantsTableProps) {
  const [editing, setEditing] = React.useState<ProductVariantDto | null>(null);

  return (
    <Card className="gap-0 pb-0">
      <CardHeader className="pb-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <CardTitle>Variações</CardTitle>
            <CardDescription>
              {variants.length === 1
                ? '1 variação cadastrada.'
                : `${formatNumber(variants.length)} variações cadastradas.`}{' '}
              A margem usa (preço − custo) ÷ preço.
            </CardDescription>
          </div>
          {/* O espelho do "Custo p/ todas" da fila de custos: o custo tinha
              campo de nível produto e o preço não tinha nenhum, então mudar o
              preço de uma camiseta de quatro tamanhos eram quatro diálogos. */}
          {variants.length > 1 ? (
            <SetProductPriceDialog
              productId={productId}
              productName={productName}
              variants={variants}
            />
          ) : null}
        </div>
      </CardHeader>

      <CardContent className="px-0">
        <div className="border-t">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="pl-6">Variante</TableHead>
                <TableHead>SKU</TableHead>
                <TableHead className="text-right">Preço</TableHead>
                <TableHead className="text-right">Preço comparativo</TableHead>
                <TableHead className="text-right">Custo</TableHead>
                <TableHead className="text-right">Margem</TableHead>
                <TableHead className="text-right">Estoque</TableHead>
                <TableHead>Nível</TableHead>
                <TableHead className="w-12 pr-6">
                  <span className="sr-only">Editar</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {variants.map((variant, index) => {
                const margin = marginOf(variant.price, variant.costPrice);

                return (
                  <TableRow key={variant.id}>
                    <TableCell className="pl-6 font-medium text-foreground">
                      {variantLabel(variant, index)}
                    </TableCell>
                    <TableCell className="tabular text-muted-foreground">
                      {variant.sku ?? '—'}
                    </TableCell>
                    <TableCell className="tabular text-right">
                      {formatCurrency(variant.price)}
                    </TableCell>
                    <TableCell className="tabular text-right text-muted-foreground">
                      {variant.compareAtPrice === null
                        ? '—'
                        : formatCurrency(variant.compareAtPrice)}
                    </TableCell>
                    <TableCell className="tabular text-right text-muted-foreground">
                      {variant.costPrice === null ? '—' : formatCurrency(variant.costPrice)}
                    </TableCell>
                    <TableCell
                      className={cn(
                        'tabular text-right',
                        margin !== null && margin < 0 ? 'text-destructive' : 'text-foreground',
                      )}
                    >
                      {formatMargin(margin)}
                    </TableCell>
                    <TableCell className="tabular text-right">
                      {variant.stockManaged ? formatNumber(variant.stock) : '—'}
                    </TableCell>
                    <TableCell>
                      <StockLevelBadge level={variant.level} />
                    </TableCell>
                    <TableCell className="pr-6 text-right">
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-8"
                        onClick={() => setEditing(variant)}
                        aria-label={`Editar ${variantLabel(variant, index)}`}
                      >
                        <Pencil />
                      </Button>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      </CardContent>

      <VariantEditDialog
        productId={productId}
        variant={editing}
        label={
          editing
            ? variantLabel(
                editing,
                variants.findIndex((item) => item.id === editing.id),
              )
            : ''
        }
        onClose={() => setEditing(null)}
      />
    </Card>
  );
}

// --- Dialog ----------------------------------------------------------------

interface VariantEditDialogProps {
  productId: string;
  variant: ProductVariantDto | null;
  label: string;
  onClose: () => void;
}

interface VariantFormState {
  price: string;
  compareAtPrice: string;
  costPrice: string;
  stock: string;
  sku: string;
}

function toFormState(variant: ProductVariantDto): VariantFormState {
  return {
    price: moneyToInput(variant.price),
    compareAtPrice: moneyToInput(variant.compareAtPrice),
    costPrice: moneyToInput(variant.costPrice),
    stock: variant.stock === null ? '' : String(variant.stock),
    sku: variant.sku ?? '',
  };
}

function VariantEditDialog({ productId, variant, label, onClose }: VariantEditDialogProps) {
  const [form, setForm] = React.useState<VariantFormState>({
    price: '',
    compareAtPrice: '',
    costPrice: '',
    stock: '',
    sku: '',
  });
  const [error, setError] = React.useState<string | null>(null);
  const [pending, startTransition] = React.useTransition();
  const [openedId, setOpenedId] = React.useState<string | null>(null);
  /**
   * The values this dialog opened with, kept so the submit can send ONLY what
   * the operator actually changed.
   *
   * Sending every field on every save is how a dashboard overwrites a
   * storefront: the values come from our last sync, so saving a row just to
   * type a cost pushes a stale price back to the store and wipes a promotion
   * someone set in the platform's own admin an hour ago.
   */
  const [initial, setInitial] = React.useState<VariantFormState | null>(null);

  // Load the fields the first render a given variant is opened on, so reopening
  // a row never shows the previous row's draft.
  if (variant && openedId !== variant.id) {
    setOpenedId(variant.id);
    setForm(toFormState(variant));
    setInitial(toFormState(variant));
    setError(null);
  }

  const previewMargin = React.useMemo(() => {
    const price = parseMoneyInput(form.price);
    const cost = parseMoneyInput(form.costPrice);
    if (!price.ok || !cost.ok || price.value === null || cost.value === null) return null;
    return marginOf(price.value, cost.value);
  }, [form.price, form.costPrice]);

  function set<K extends keyof VariantFormState>(key: K, value: string) {
    setForm((state) => ({ ...state, [key]: value }));
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!variant || !initial) return;

    // Only what was touched. Each field is validated when — and only when — it
    // is part of the patch, so an untouched field can never fail a save.
    const input: UpdateVariantInput = {};

    // Price and comparative travel TOGETHER. A promotion is two numbers — what
    // the customer pays and the value shown crossed out — so a patch carrying
    // only one of them cannot express it, and the platform would read the
    // missing half as "no promotion". Touch either field and both are sent.
    if (
      form.price !== initial.price ||
      form.compareAtPrice !== initial.compareAtPrice
    ) {
      const price = parseMoneyInput(form.price);
      if (!price.ok || price.value === null) {
        setError('Informe um preço válido, por exemplo 89,90.');
        return;
      }

      const compareAtPrice = parseMoneyInput(form.compareAtPrice);
      if (!compareAtPrice.ok) {
        setError('O preço comparativo precisa ser um número válido ou ficar vazio.');
        return;
      }

      if (compareAtPrice.value !== null && compareAtPrice.value <= price.value) {
        setError(
          'Para criar uma promoção, o preço comparativo precisa ser MAIOR que o preço. ' +
            'Deixe-o vazio se a peça não está em promoção.',
        );
        return;
      }

      input.price = price.value;
      input.compareAtPrice = compareAtPrice.value;
    }

    if (form.costPrice !== initial.costPrice) {
      const costPrice = parseMoneyInput(form.costPrice);
      if (!costPrice.ok) {
        setError('O custo precisa ser um número válido ou ficar vazio.');
        return;
      }
      input.costPrice = costPrice.value;
    }

    if (form.sku.trim() !== initial.sku.trim()) {
      input.sku = form.sku.trim() === '' ? null : form.sku.trim();
    }

    // A variant without stock control has no stock number to send — the API
    // would reject `null`, and writing a value there would not change its level.
    if (variant.stockManaged && form.stock.trim() !== initial.stock.trim()) {
      const rawStock = form.stock.trim();
      const stock = Number(rawStock);
      if (rawStock === '' || !Number.isInteger(stock) || stock < 0) {
        setError('O estoque precisa ser um número inteiro igual ou maior que zero.');
        return;
      }
      input.stock = stock;
    }

    if (Object.keys(input).length === 0) {
      onClose();
      return;
    }

    setError(null);
    startTransition(async () => {
      const result = await updateVariant(productId, variant.id, input);
      if (result.ok) {
        if (result.warning) toast.warning(result.warning);
        else toast.success('Variação atualizada.');
        onClose();
      } else {
        setError(result.message);
        toast.error(result.message);
      }
    });
  }

  return (
    <Dialog
      open={variant !== null}
      onOpenChange={(open) => {
        if (!open && !pending) onClose();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Editar variação</DialogTitle>
          <DialogDescription>{label || 'Ajuste preços, custo e estoque.'}</DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="variant-price">Preço (R$)</Label>
              <Input
                id="variant-price"
                inputMode="decimal"
                value={form.price}
                onChange={(event) => set('price', event.target.value)}
                placeholder="89,90"
                disabled={pending}
                autoComplete="off"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="variant-compare">Preço comparativo (R$)</Label>
              <Input
                id="variant-compare"
                inputMode="decimal"
                value={form.compareAtPrice}
                onChange={(event) => set('compareAtPrice', event.target.value)}
                placeholder="Opcional"
                disabled={pending}
                autoComplete="off"
                aria-describedby="variant-compare-hint"
              />
              <p id="variant-compare-hint" className="text-xs text-muted-foreground">
                É o preço riscado, e precisa ser <strong>maior</strong> que o preço. Promoção
                na loja = os dois campos juntos: o cliente paga o Preço e vê este riscado.
                Vazio significa sem promoção.
              </p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="variant-cost">Custo (R$)</Label>
              <Input
                id="variant-cost"
                inputMode="decimal"
                value={form.costPrice}
                onChange={(event) => set('costPrice', event.target.value)}
                placeholder="Opcional"
                disabled={pending}
                autoComplete="off"
              />
              <p className="text-xs text-muted-foreground">
                Margem: <span className="tabular">{formatMargin(previewMargin)}</span>
              </p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="variant-stock">Estoque</Label>
              <Input
                id="variant-stock"
                type="number"
                min={0}
                step={1}
                value={form.stock}
                onChange={(event) => set('stock', event.target.value)}
                disabled={pending || variant?.stockManaged === false}
                autoComplete="off"
              />
              {variant?.stockManaged === false ? (
                <p className="text-xs text-muted-foreground">
                  Esta variação não tem controle de estoque.
                </p>
              ) : null}
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="variant-sku">SKU</Label>
            <Input
              id="variant-sku"
              value={form.sku}
              onChange={(event) => set('sku', event.target.value)}
              placeholder="Opcional"
              maxLength={120}
              disabled={pending}
              autoComplete="off"
            />
          </div>

          {error ? (
            <p className="flex items-start gap-2 text-sm text-destructive" role="alert">
              <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
              {error}
            </p>
          ) : null}

          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose} disabled={pending}>
              Cancelar
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? <Loader2 className="animate-spin" aria-hidden /> : null}
              Salvar variação
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
