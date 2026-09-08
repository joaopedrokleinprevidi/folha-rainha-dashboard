import Link from 'next/link';
import { ArrowRight, TriangleAlert } from 'lucide-react';

interface DemoBannerProps {
  storeName?: string | null;
}

export function DemoBanner({ storeName }: DemoBannerProps) {
  return (
    <div className="border-b border-warning/30 bg-warning/15">
      <div className="mx-auto flex w-full max-w-[1400px] flex-wrap items-center gap-x-2 gap-y-1 px-6 py-2 text-xs text-foreground lg:px-8">
        <TriangleAlert className="size-3.5 shrink-0 text-warning" aria-hidden />
        <p>
          <span className="font-medium">Dados de demonstração</span>
          {storeName ? <span className="text-muted-foreground"> em {storeName}</span> : null} —
          conecte a Nuvemshop para ver os números reais da loja.
        </p>
        <Link
          href="/settings/integrations"
          className="ml-auto inline-flex items-center gap-1 font-medium text-foreground underline-offset-4 hover:underline"
        >
          Conectar loja
          <ArrowRight className="size-3.5" aria-hidden />
        </Link>
      </div>
    </div>
  );
}
