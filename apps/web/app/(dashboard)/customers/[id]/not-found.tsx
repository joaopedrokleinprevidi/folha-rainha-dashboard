import Link from 'next/link';
import { UserSearch } from 'lucide-react';

import { EmptyState } from '@/components/shared/empty-state';
import { Button } from '@/components/ui/button';

export default function CustomerNotFound() {
  return (
    <EmptyState
      className="mt-8"
      icon={<UserSearch />}
      title="Cliente não encontrado"
      description="Este cliente não existe nesta loja, ou foi removido na última sincronização."
      action={
        <Button asChild variant="outline">
          <Link href="/customers">Voltar para clientes</Link>
        </Button>
      }
    />
  );
}
