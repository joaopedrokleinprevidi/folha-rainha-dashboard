import { PageHeader } from '@/components/shared/page-header';
import { Skeleton } from '@/components/ui/skeleton';

export default function Loading() {
  return (
    <div>
      <PageHeader
        title="Regras de custo"
        description="Embalagem, estampa, royalty: o custo que não cabe num número só por variação."
      />
      <Skeleton className="h-56 rounded-lg" />
    </div>
  );
}
