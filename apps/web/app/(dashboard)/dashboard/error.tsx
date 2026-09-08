'use client';

import { RefreshCw, TriangleAlert } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';

/**
 * The dashboard's error boundary. The store owner cannot act on a stack trace,
 * so it says what happened in plain Portuguese and offers the one useful move.
 */
export default function DashboardError({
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
          Não foi possível carregar a visão geral
        </h2>
        <p className="mt-2 text-sm text-muted-foreground">
          Os dados da loja não responderam agora. Isso costuma ser temporário — tente de novo em
          alguns instantes.
        </p>
        {error.digest ? (
          <p className="tabular mt-3 text-xs text-muted-foreground/80">
            Código do erro: {error.digest}
          </p>
        ) : null}
        <Button onClick={reset} className="mt-6">
          <RefreshCw aria-hidden />
          Tentar novamente
        </Button>
      </CardContent>
    </Card>
  );
}
