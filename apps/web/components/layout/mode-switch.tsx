'use client';

import * as React from 'react';
import { GraduationCap, Loader2, RotateCcw, Store } from 'lucide-react';
import { toast } from 'sonner';

import { resetTraining, setTrainingMode } from '@/app/(dashboard)/mode-actions';
import { cn } from '@/lib/utils';

/**
 * The two tabs: the real shop, and the sandbox.
 *
 * Rendered as a segmented control rather than a toggle because a toggle asks
 * "on or off" and the honest question is "which store am I in". The state has
 * to be readable at a glance from anywhere — the whole risk of this feature is
 * an operator forgetting which side they are on and believing their real
 * numbers vanished.
 */
export function ModeSwitch({ training }: { training: boolean }) {
  const [pending, startTransition] = React.useTransition();

  function switchTo(next: boolean): void {
    if (next === training || pending) return;
    startTransition(async () => {
      await setTrainingMode(next);
      toast.success(next ? 'Você está no modo treino.' : 'De volta à loja real.');
    });
  }

  return (
    <div
      role="group"
      aria-label="Modo do painel"
      className="flex items-center gap-0.5 rounded-lg border bg-muted/40 p-0.5"
    >
      <ModeButton
        active={!training}
        disabled={pending}
        onClick={() => switchTo(false)}
        icon={<Store className="size-3.5" aria-hidden />}
        label="Loja real"
      />
      <ModeButton
        active={training}
        disabled={pending}
        onClick={() => switchTo(true)}
        icon={<GraduationCap className="size-3.5" aria-hidden />}
        label="Treino"
        accent
      />
      {pending ? (
        <Loader2 className="mx-1 size-3.5 animate-spin text-muted-foreground" aria-hidden />
      ) : null}
    </div>
  );
}

function ModeButton({
  active,
  disabled,
  onClick,
  icon,
  label,
  accent,
}: {
  active: boolean;
  disabled: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
  accent?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-pressed={active}
      className={cn(
        'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs transition-colors',
        'focus-visible:ring-[3px] focus-visible:ring-accent/40 focus-visible:outline-none',
        active
          ? accent
            ? 'bg-warning/25 font-medium text-foreground'
            : 'bg-card font-medium text-foreground shadow-xs'
          : 'text-muted-foreground hover:text-foreground',
      )}
    >
      {icon}
      {label}
    </button>
  );
}

/**
 * The band that makes the sandbox impossible to mistake for the shop.
 *
 * Loud on purpose. Everything below it is fake, nothing reaches the storefront,
 * and the one failure mode worth designing against is someone editing prices
 * here and wondering why the store never changed.
 */
export function TrainingBanner({ storeName }: { storeName?: string | null }) {
  const [pending, startTransition] = React.useTransition();

  return (
    <div className="border-b border-warning/40 bg-warning/20">
      <div className="mx-auto flex w-full max-w-[1400px] flex-wrap items-center gap-x-3 gap-y-1 px-6 py-2 text-xs lg:px-8">
        <GraduationCap className="size-4 shrink-0 text-warning" aria-hidden />
        <p>
          <span className="font-medium">Modo treino</span>
          {storeName ? <span className="text-muted-foreground"> · {storeName}</span> : null}{' '}
          — mexa em tudo à vontade. Nada aqui chega na sua loja de verdade.
        </p>

        <button
          type="button"
          disabled={pending}
          onClick={() =>
            startTransition(async () => {
              const result = await resetTraining();
              if (result.ok) {
                toast.success(
                  result.removed === 0
                    ? 'Nada para zerar — o treino já estava limpo.'
                    : `Modo treino zerado: ${result.removed} lançamento(s) removido(s).`,
                );
              } else {
                toast.error(result.message);
              }
            })
          }
          className="ml-auto inline-flex items-center gap-1 font-medium underline-offset-4 hover:underline disabled:opacity-60"
        >
          {pending ? (
            <Loader2 className="size-3.5 animate-spin" aria-hidden />
          ) : (
            <RotateCcw className="size-3.5" aria-hidden />
          )}
          Zerar o que eu criei
        </button>
      </div>
    </div>
  );
}
