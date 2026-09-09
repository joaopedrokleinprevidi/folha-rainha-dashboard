'use client';

import * as React from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { usePathname } from 'next/navigation';
import { Lightbulb, X } from 'lucide-react';

import {
  guideFor,
  type BadgeTone,
  type ScreenGuide as Guide,
} from '@/components/shared/screen-guides';
import { cn } from '@/lib/utils';

/**
 * O que esta tela faz pelo negócio.
 *
 * Deriva o conteúdo do pathname em vez de exigir uma prop em cada página: são
 * vinte telas, e um guia que depende de alguém lembrar de passá-lo é um guia que
 * some na próxima tela criada. Sem texto para a rota, o botão simplesmente não
 * aparece.
 */
export function ScreenGuide() {
  const pathname = usePathname();
  const guide = React.useMemo(() => guideFor(pathname), [pathname]);

  if (!guide) return null;

  return (
    <DialogPrimitive.Root>
      <DialogPrimitive.Trigger asChild>
        <button
          type="button"
          aria-label={`Como funciona: ${guide.title}`}
          className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg border border-warning/40 bg-warning/10 text-warning transition-colors hover:bg-warning/20 focus-visible:ring-[3px] focus-visible:ring-accent/40 focus-visible:outline-none"
        >
          <Lightbulb className="size-4" aria-hidden />
        </button>
      </DialogPrimitive.Trigger>

      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[2px] data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=closed]:animate-out data-[state=closed]:fade-out-0" />
        <DialogPrimitive.Content
          className={cn(
            'fixed inset-y-0 right-0 z-50 flex w-full max-w-md flex-col border-l bg-card shadow-xl',
            'duration-200 data-[state=open]:animate-in data-[state=open]:slide-in-from-right',
            'data-[state=closed]:animate-out data-[state=closed]:slide-out-to-right',
          )}
        >
          <GuideBody guide={guide} />
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

function GuideBody({ guide }: { guide: Guide }) {
  return (
    <>
      <div className="flex items-start gap-3 border-b px-5 py-4">
        <span className="mt-0.5 inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-warning/15 text-warning">
          <Lightbulb className="size-4" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <DialogPrimitive.Title className="font-display text-lg leading-tight">
            {guide.title}
          </DialogPrimitive.Title>
          <DialogPrimitive.Description className="mt-1 text-sm text-muted-foreground">
            {guide.answers}
          </DialogPrimitive.Description>
        </div>
        <DialogPrimitive.Close
          aria-label="Fechar"
          className="rounded-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-accent/40 focus-visible:outline-none"
        >
          <X className="size-4" aria-hidden />
        </DialogPrimitive.Close>
      </div>

      <div className="scrollbar-thin min-h-0 flex-1 space-y-6 overflow-y-auto px-5 py-5 text-sm">
        <div className="flex flex-wrap gap-1.5">
          {guide.badges.map((badge) => (
            <Badge key={badge.label} tone={badge.tone}>
              {badge.label}
            </Badge>
          ))}
        </div>

        <Section title="Por que isso importa">
          {guide.why.map((paragraph) => (
            <p key={paragraph} className="text-muted-foreground">
              {paragraph}
            </p>
          ))}
        </Section>

        <Section title="Como usar">
          <ol className="space-y-2">
            {guide.how.map((step, index) => (
              <li key={step} className="flex gap-2.5 text-muted-foreground">
                <span className="mt-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-muted text-[11px] font-medium text-foreground">
                  {index + 1}
                </span>
                <span>{step}</span>
              </li>
            ))}
          </ol>
        </Section>

        {guide.watch?.length ? (
          <Section title="Fique atento">
            <ul className="space-y-2">
              {guide.watch.map((item) => (
                <li
                  key={item}
                  className="rounded-md border border-warning/30 bg-warning/10 p-2.5 text-foreground"
                >
                  {item}
                </li>
              ))}
            </ul>
          </Section>
        ) : null}
      </div>
    </>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2.5">
      <h3 className="text-[11px] font-medium tracking-[0.14em] text-muted-foreground uppercase">
        {title}
      </h3>
      {children}
    </section>
  );
}

/** Cada tom nomeia um tipo de impacto, não uma cor por enfeite. */
const TONE_CLASSES: Record<BadgeTone, string> = {
  money: 'border-success/30 bg-success/10 text-success',
  risk: 'border-destructive/30 bg-destructive/10 text-destructive',
  time: 'border-accent/30 bg-accent/10 text-accent',
  growth: 'border-primary/30 bg-primary/10 text-primary',
  neutral: 'border-border bg-muted text-muted-foreground',
};

function Badge({ tone, children }: { tone: BadgeTone; children: React.ReactNode }) {
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium',
        TONE_CLASSES[tone],
      )}
    >
      {children}
    </span>
  );
}
