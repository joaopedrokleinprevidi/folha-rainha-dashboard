import { PageHeader } from '@/components/shared/page-header';
import { Skeleton } from '@/components/ui/skeleton';

export default function Loading() {
  return (
    <div>
      <PageHeader
        title="Resultado do mês"
        description="O lucro das vendas menos o que custou manter a loja de pé."
      />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        <Skeleton className="h-64 rounded-lg" />
        <div className="space-y-6">
          <Skeleton className="h-40 rounded-lg" />
          <Skeleton className="h-32 rounded-lg" />
        </div>
      </div>
      <Skeleton className="mt-6 h-48 rounded-lg" />
    </div>
  );
}
