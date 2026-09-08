'use client';

import { useActionState, useEffect, useRef, useState } from 'react';
import { useFormStatus } from 'react-dom';
import { Loader2, X } from 'lucide-react';
import { toast } from 'sonner';

import { updateStoreSettings, type SettingsActionResult } from '@/app/(dashboard)/settings/actions';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';
import type { StoreSummary } from '@/types/api';

const INITIAL_STATE: SettingsActionResult = { ok: false, message: '' };

/** The API sends reais as a number; the input wants a plain decimal string. */
function goalToField(goal: number | null | undefined): string {
  return goal === null || goal === undefined || goal <= 0 ? '' : String(goal);
}

/**
 * The store preferences the operator owns.
 *
 * Everything else on the store — name, domain, currency — belongs to the
 * platform and would be overwritten by the next sync. These four are ours: they
 * change how the dashboard reads the same data, never the data itself.
 */
export function StoreSettingsForm({ store }: { store: StoreSummary }) {
  const [state, formAction] = useActionState(updateStoreSettings, INITIAL_STATE);
  const lastMessage = useRef<string | null>(null);

  const [goal, setGoal] = useState(() => goalToField(store.monthlyRevenueGoal));

  // A save re-renders the Server Component with fresh values; the controlled
  // field has to follow, or it would keep showing the draft that was just sent.
  const [appliedGoal, setAppliedGoal] = useState(store.monthlyRevenueGoal);
  if (appliedGoal !== store.monthlyRevenueGoal) {
    setAppliedGoal(store.monthlyRevenueGoal);
    setGoal(goalToField(store.monthlyRevenueGoal));
  }

  useEffect(() => {
    if (!state.message || state.message === lastMessage.current) return;
    lastMessage.current = state.message;
    if (state.ok) toast.success(state.message);
    else toast.error(state.message);
  }, [state]);

  return (
    <form action={formAction} className="space-y-6">
      <input type="hidden" name="storeId" value={store.id} />

      <div className="grid gap-5 *:min-w-0 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="monthlyRevenueGoal">Meta de faturamento mensal</Label>
          <div className="relative">
            <span
              className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-sm text-muted-foreground"
              aria-hidden
            >
              R$
            </span>
            <Input
              id="monthlyRevenueGoal"
              name="monthlyRevenueGoal"
              type="number"
              inputMode="decimal"
              min={0}
              max={100000000}
              step="0.01"
              value={goal}
              onChange={(event) => setGoal(event.target.value)}
              placeholder="sem meta"
              className="tabular pr-9 pl-10"
              aria-describedby="monthlyRevenueGoal-hint"
            />
            {goal ? (
              <button
                type="button"
                onClick={() => setGoal('')}
                aria-label="Limpar a meta"
                className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
              >
                <X className="size-4" />
              </button>
            ) : null}
          </div>
          <p id="monthlyRevenueGoal-hint" className="text-xs text-muted-foreground">
            Aparece como barra de progresso no topo do painel, com o ritmo esperado até hoje. Em
            branco, o painel não cobra meta nenhuma.
          </p>
        </div>

        <div className="space-y-2">
          <Label htmlFor="ownerMonthlySalary">Meu salário</Label>
          <div className="relative">
            <span
              className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-sm text-muted-foreground"
              aria-hidden
            >
              R$
            </span>
            <Input
              id="ownerMonthlySalary"
              name="ownerMonthlySalary"
              type="number"
              inputMode="decimal"
              min={0}
              max={100000000}
              step="0.01"
              defaultValue={store.ownerMonthlySalary ?? ''}
              placeholder="não definido"
              className="tabular pr-9 pl-10"
              aria-describedby="ownerMonthlySalary-hint"
            />
          </div>
          <p id="ownerMonthlySalary-hint" className="text-xs text-muted-foreground">
            O que o seu trabalho custa por mês. Sai só do Resultado do mês, nunca do caixa —
            o caixa só se mexe quando você tira dinheiro de verdade. Em branco, o resultado
            trata o seu trabalho como de graça, e a margem de cada peça vira ficção.
          </p>
        </div>

        <div className="space-y-2">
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
            className="tabular"
            aria-describedby="lowStockThreshold-hint"
          />
          <p id="lowStockThreshold-hint" className="text-xs text-muted-foreground">
            Variantes com estoque igual ou abaixo deste número aparecem como{' '}
            <span className="text-foreground">estoque baixo</span> no painel e na tela de Estoque.
          </p>
        </div>

        <div className="space-y-2">
          <Label htmlFor="deadStockDays">Dias para considerar estoque parado</Label>
          <Input
            id="deadStockDays"
            name="deadStockDays"
            type="number"
            min={1}
            max={3650}
            step={1}
            required
            defaultValue={store.deadStockDays ?? 60}
            className="tabular"
            aria-describedby="deadStockDays-hint"
          />
          <p id="deadStockDays-hint" className="text-xs text-muted-foreground">
            Uma variação com estoque que passa este tempo sem vender entra em{' '}
            <span className="text-foreground">Estoque parado</span>.
          </p>
        </div>
      </div>

      <ShippingSwitch defaultChecked={store.shippingIsPassThrough ?? true} />

      <SaveButton />
    </form>
  );
}

/**
 * A switch, not a checkbox: this is a setting that takes effect, not a value
 * being collected. The native input stays in the DOM (screen-reader-only) so
 * the keyboard, the form and `FormData` all keep working — the visible track is
 * painted from its `:checked` state through the `peer` variants.
 */
function ShippingSwitch({ defaultChecked }: { defaultChecked: boolean }) {
  return (
    <label className="flex cursor-pointer items-start gap-3 rounded-lg border p-4 transition-colors has-[:focus-visible]:border-ring">
      <input
        type="checkbox"
        // A checkbox drawn as a switch should be announced as one: "ligado" /
        // "desligado", not "marcado".
        role="switch"
        name="shippingIsPassThrough"
        defaultChecked={defaultChecked}
        className="peer sr-only"
      />
      <span
        aria-hidden
        className={cn(
          'mt-0.5 flex h-5 w-9 shrink-0 items-center rounded-full bg-input p-0.5 transition-colors',
          'peer-checked:bg-primary peer-focus-visible:ring-[3px] peer-focus-visible:ring-ring/50',
          // The knob is a CHILD of the track, not a sibling of the input, so it
          // cannot carry a peer- variant of its own: the track moves it.
          'peer-checked:*:translate-x-4',
        )}
      >
        <span className="size-4 rounded-full bg-card shadow-xs transition-transform" />
      </span>
      <span className="min-w-0 space-y-1">
        <span className="block text-sm leading-none font-medium">Frete é repasse</span>
        <span className="block text-xs text-muted-foreground">
          Ligado, o frete cobrado do cliente é tratado como repasse à transportadora e fica fora do
          cálculo de lucro. Desligado, ele entra como receita no lucro. Em nenhum dos dois casos o
          custo pago à transportadora é subtraído — isso ainda não existe no sistema. O faturamento
          sempre inclui o frete, porque usa o total do pedido.
        </span>
      </span>
    </label>
  );
}

function SaveButton() {
  const { pending } = useFormStatus();

  return (
    <Button type="submit" variant="outline" disabled={pending}>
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
