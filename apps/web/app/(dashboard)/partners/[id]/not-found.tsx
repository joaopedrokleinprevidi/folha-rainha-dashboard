import Link from 'next/link';
import { UserSearch } from 'lucide-react';

import { EmptyState } from '@/components/shared/empty-state';
import { Button } from '@/components/ui/button';

export default function PartnerNotFound() {
  return (
    <EmptyState
      className="mt-8"
      icon={<UserSearch />}
      title="Parceiro não encontrado"
      description="Este parceiro não existe nesta loja, ou foi excluído do cadastro."
      action={
        <Button asChild variant="outline">
          <Link href="/partners">Voltar para parceiros</Link>
        </Button>
      }
    />
  );
}
