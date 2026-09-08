import Link from 'next/link';
import { PackageSearch } from 'lucide-react';

import { EmptyState } from '@/components/shared/empty-state';
import { Button } from '@/components/ui/button';

export default function OrderNotFound() {
  return (
    <EmptyState
      className="mt-8"
      icon={<PackageSearch />}
      title="Pedido não encontrado"
      description="Este pedido não existe nesta loja, ou foi removido na última sincronização."
      action={
        <Button asChild variant="outline">
          <Link href="/orders">Voltar para pedidos</Link>
        </Button>
      }
    />
  );
}
