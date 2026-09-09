'use client';

import * as React from 'react';
import { Loader2, Tags, TriangleAlert } from 'lucide-react';
import { toast } from 'sonner';

import { updateVariant } from '@/app/(dashboard)/products/actions';
import { Button } from '@/components/ui/button';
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
import { formatCurrency, formatNumber } from '@/lib/format';
import type { ProductVariantDto } from '@/types/api';

/**
 * O mesmo preço em todas as variações do produto, de uma vez.
 *
 * Existia campo de nível PRODUTO para o CUSTO (a coluna "Custo p/ todas" da fila
 * de custos) e nenhum para o PREÇO: para mudar o preço de uma camiseta de quatro
 * tamanhos eram quatro diálogos e o mesmo número digitado quatro vezes. Era essa
 * assimetria que fazia o dono dizer que não achava onde precificar por produto.
 *
 * Ao contrário do custo, isto SAI DAQUI: preço é dado da vitrine e a plataforma
 * é a dona dele. Por isso o aviso é grande, o resumo diz de quanto para quanto,
 * e o botão só age depois de o operador ver os dois números.
 */
export function SetProductPriceDialog({
  productId,
  productName,
  variants,
}: {
  productId: string;
  productName: string;
  variants: ProductVariantDto[];
}) {
  const [open, setOpen] = React.useState(false);
  const [value, setValue] = React.useState('');
  const [saving, startSaving] = React.useTransition();

  const price = parseNumber(value);
  const valid = price !== null && price > 0;

  const current = React.useMemo(() => {
    const prices = variants.map((variant) => variant.price);
    return { min: Math.min(...prices), max: Math.max(...prices) };
  }, [variants]);

  function apply() {
    if (!valid) {
      toast.error('Informe um preço válido.');
      return;
    }

    startSaving(async () => {
      let changed = 0;
      const failures: string[] = [];

      // Uma chamada por variação, em série: é o mesmo endpoint que o diálogo de
      // variação já usa, e cada uma escreve na plataforma. Em série para que um
      // erro no meio pare de propagar e o operador saiba quantas entraram.
      for (const variant of variants) {
        if (variant.price === price) continue;

        const result = await updateVariant(productId, variant.id, { price });
        if (result.ok) changed += 1;
        else failures.push(result.message);
      }

      if (changed === 0 && failures.length === 0) {
        toast.info('Todas as variações já estavam com esse preço.');
        setOpen(false);
        return;
      }

      if (failures.length > 0) {
        toast.error(
          `${formatNumber(changed)} de ${formatNumber(variants.length)} atualizadas. ${failures[0]}`,
        );
        return;
      }

      setOpen(false);
      setValue('');
      toast.success(
        `${formatNumber(changed)} ${changed === 1 ? 'variação atualizada' : 'variações atualizadas'} para ${formatCurrency(price)}.`,
      );
    });
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        <Tags aria-hidden />
        Preço de todas
      </Button>

      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Preço de todas as variações</DialogTitle>
          <DialogDescription>
            Escreve o mesmo preço nas {formatNumber(variants.length)} variações de{' '}
            {productName}. Depois dá para abrir uma variação e acertar só ela.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-1.5">
          <Label htmlFor="product-price">Preço (R$)</Label>
          <Input
            id="product-price"
            inputMode="decimal"
            value={value}
            onChange={(event) => setValue(event.target.value)}
            placeholder="89,90"
            className="tabular h-9 w-36 text-right"
            disabled={saving}
          />
          <p className="text-xs text-muted-foreground">
            Hoje{' '}
            {current.min === current.max ? (
              formatCurrency(current.min)
            ) : (
              <>
                de {formatCurrency(current.min)} a {formatCurrency(current.max)}
              </>
            )}
            .
          </p>
        </div>

        <p className="flex gap-2 rounded-lg border border-warning/40 bg-warning/10 p-3 text-xs">
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
          <span>
            <strong className="font-medium">Isto muda o preço na sua loja.</strong> Preço é
            dado da vitrine: o que for salvo aqui vai para a plataforma e passa a valer para
            quem estiver comprando. Custo não — esse fica só aqui dentro.
          </span>
        </p>

        <DialogFooter>
          <Button variant="ghost" onClick={() => setOpen(false)} disabled={saving}>
            Cancelar
          </Button>
          <Button onClick={apply} disabled={saving || !valid}>
            {saving ? <Loader2 className="animate-spin" aria-hidden /> : null}
            {valid ? `Aplicar ${formatCurrency(price)}` : 'Aplicar'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Aceita o que um teclado brasileiro digita: "89,90", "89.90", "1.234,56". */
function parseNumber(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed === '') return null;

  const normalized = trimmed.includes(',')
    ? trimmed.replace(/\./g, '').replace(',', '.')
    : trimmed;

  const parsed = Number(normalized);
  return Number.isFinite(parsed) && parsed >= 0 ? Math.round(parsed * 100) / 100 : null;
}
