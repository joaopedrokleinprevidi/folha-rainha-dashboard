'use client';

import * as React from 'react';
import { Check, Loader2 } from 'lucide-react';
import { toast } from 'sonner';

import { updateStock } from '@/app/(dashboard)/inventory/actions';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

interface StockEditorProps {
  variantId: string;
  productId: string;
  /** Null whenever the platform does not track this variant. */
  stock: number | null;
  stockManaged: boolean;
  /** Used for the accessible label, e.g. "Camiseta Rainha da Mata — G". */
  label: string;
}

function toInputValue(stock: number | null): string {
  return stock === null ? '' : String(stock);
}

/**
 * Inline stock editor. The typed value stays on screen while the Server Action
 * runs — an optimistic read that the revalidated page then confirms. A failure
 * restores the number the server still holds.
 */
export function StockEditor({
  variantId,
  productId,
  stock,
  stockManaged,
  label,
}: StockEditorProps) {
  const [committed, setCommitted] = React.useState(stock);
  const [value, setValue] = React.useState(() => toInputValue(stock));
  const [pending, startTransition] = React.useTransition();

  // Adopt the server's number whenever it changes underneath us (a save landed,
  // a filter re-fetched the page), without interrupting an in-flight edit.
  if (!pending && committed !== stock) {
    setCommitted(stock);
    setValue(toInputValue(stock));
  }

  if (!stockManaged) {
    return <span className="text-sm text-muted-foreground">Sem controle</span>;
  }

  const parsed = Number(value.trim());
  const valid = value.trim() !== '' && Number.isInteger(parsed) && parsed >= 0;
  const dirty = valid && parsed !== stock;

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!dirty || pending) return;

    startTransition(async () => {
      const result = await updateStock(variantId, parsed, productId);
      if (result.ok) {
        setCommitted(parsed);
        if (result.warning) toast.warning(result.warning);
        else toast.success(`Estoque atualizado: ${label}`);
      } else {
        setValue(toInputValue(stock));
        toast.error(result.message);
      }
    });
  }

  return (
    <form onSubmit={handleSubmit} className="flex items-center justify-end gap-1.5">
      <Input
        type="number"
        min={0}
        step={1}
        value={value}
        onChange={(event) => setValue(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') setValue(toInputValue(stock));
        }}
        disabled={pending}
        aria-invalid={value.trim() !== '' && !valid}
        aria-label={`Estoque de ${label}`}
        className="tabular h-8 w-20 text-right"
      />
      <Button
        type="submit"
        size="icon"
        variant={dirty ? 'default' : 'ghost'}
        className="size-8"
        disabled={!dirty || pending}
        aria-label={`Salvar estoque de ${label}`}
      >
        {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Check aria-hidden />}
      </Button>
    </form>
  );
}
