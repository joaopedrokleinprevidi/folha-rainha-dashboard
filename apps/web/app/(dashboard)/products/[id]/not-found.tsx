import Link from 'next/link';
import { PackageSearch } from 'lucide-react';

import { EmptyState } from '@/components/shared/empty-state';
import { Button } from '@/components/ui/button';

export default function ProductNotFound() {
  return (
    <EmptyState
      className="mt-10"
      icon={<PackageSearch />}
      title="Produto não encontrado"
      description="Este produto pode ter sido removido do catálogo ou nunca chegou a ser sincronizado com o painel."
      action={
        <Button asChild>
          <Link href="/products">Voltar para produtos</Link>
        </Button>
      }
    />
  );
}
