'use client';

import Link from 'next/link';
import { RefreshCw, TriangleAlert } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';

/**
 * The error boundary for the whole pricing area — it also covers
 * /pricing/costs and /pricing/fees, which are nested segments.
 *
 * The store owner cannot act on a stack trace, so it says what happened in
 * plain Portuguese and offers the two useful moves.
 */
export default function PricingError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <Card className="mx-auto mt-10 max-w-lg">
      <CardContent className="flex flex-col items-center px-8 py-10 text-center">
        <div className="mb-5 flex size-12 items-center justify-center rounded-full bg-destructive/12 text-destructive [&_svg]:size-5">
          <TriangleAlert aria-hidden />
        </div>
        <h2 className="font-display text-xl text-foreground">
          Não foi possível calcular o lucro
        </h2>
        <p className="mt-2 text-sm text-muted-foreground">
          Os dados de precificação não responderam agora. Isso costuma ser temporário — tente
          de novo em alguns instantes.
        </p>
        {error.digest ? (
          <p className="tabular mt-3 text-xs text-muted-foreground/80">
            Código do erro: {error.digest}
          </p>
        ) : null}
        <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
          <Button onClick={reset}>
            <RefreshCw aria-hidden />
            Tentar novamente
          </Button>
          <Button asChild variant="outline">
            <Link href="/pricing">Voltar ao painel</Link>
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
