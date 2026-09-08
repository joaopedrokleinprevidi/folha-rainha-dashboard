'use client';

import { useActionState, useEffect, useRef } from 'react';
import { useFormStatus } from 'react-dom';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';

import { updateStoreSettings, type SettingsActionResult } from '@/app/(dashboard)/settings/actions';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { StoreSummary } from '@/types/api';

const INITIAL_STATE: SettingsActionResult = { ok: false, message: '' };

/**
 * The only writable field on the store: everything else is owned by the
 * platform and would be overwritten on the next sync.
 */
export function StoreSettingsForm({ store }: { store: StoreSummary }) {
  const [state, formAction] = useActionState(updateStoreSettings, INITIAL_STATE);
  const lastMessage = useRef<string | null>(null);

  useEffect(() => {
    if (!state.message || state.message === lastMessage.current) return;
    lastMessage.current = state.message;
    if (state.ok) toast.success(state.message);
    else toast.error(state.message);
  }, [state]);

  return (
    <form action={formAction} className="flex flex-col gap-3 sm:flex-row sm:items-end">
      <input type="hidden" name="storeId" value={store.id} />

      <div className="min-w-0 flex-1 space-y-2">
        <Label htmlFor="lowStockThreshold">Alerta de estoque baixo</Label>
        <Input
          id="lowStockThreshold"
          name="lowStockThreshold"
          type="number"
          min={0}
          max={10000}
          step={1}
          required
          defaultValue={store.lowStockThreshold}
          className="tabular sm:max-w-[10rem]"
          aria-describedby="lowStockThreshold-hint"
        />
        <p id="lowStockThreshold-hint" className="text-xs text-muted-foreground">
          Variantes com estoque igual ou abaixo deste número aparecem como{' '}
          <span className="text-foreground">estoque baixo</span> no painel e na tela de Estoque.
        </p>
      </div>

      <SaveButton />
    </form>
  );
}

function SaveButton() {
  const { pending } = useFormStatus();

  return (
    <Button type="submit" variant="outline" disabled={pending} className="sm:mb-[1.875rem]">
      {pending ? (
        <>
          <Loader2 className="size-4 animate-spin" aria-hidden />
          Salvando...
        </>
      ) : (
        'Salvar'
      )}
    </Button>
  );
}
