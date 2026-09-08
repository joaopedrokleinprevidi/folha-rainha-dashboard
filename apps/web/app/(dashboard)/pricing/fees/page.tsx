import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowLeft, TriangleAlert } from 'lucide-react';

import { FeeRulesPanel } from '@/components/pricing/fee-rules-panel';
import { EmptyState } from '@/components/shared/empty-state';
import { PageHeader } from '@/components/shared/page-header';
import { Button } from '@/components/ui/button';
import { ApiRequestError, apiFetch } from '@/lib/api';
import type { PaymentFeeRuleDto } from '@/types/api';

export const metadata: Metadata = {
  title: 'Taxas de pagamento',
  description:
    'As regras do seu adquirente — a única fonte da taxa que o painel desconta de cada venda.',
};

export default async function PricingFeesPage() {
  let rules: PaymentFeeRuleDto[] | null = null;
  let errorMessage: string | null = null;

  try {
    rules = await apiFetch<PaymentFeeRuleDto[]>('/pricing/fee-rules');
  } catch (error) {
    // Anything that is not an API error — a redirect to /login above all — has
    // to keep bubbling.
    if (!(error instanceof ApiRequestError)) throw error;
    errorMessage = error.body?.message ?? 'Não foi possível carregar as regras de taxa.';
  }

  return (
    <div>
      <PageHeader
        title="Taxas de pagamento"
        description="O que o adquirente fica de cada venda. Nenhuma plataforma informa esse valor, então ele é cadastrado aqui e aplicado pelo motor de lucro a cada pedido."
      >
        <Button asChild variant="outline" size="sm">
          <Link href="/pricing">
            <ArrowLeft aria-hidden />
            Voltar ao lucro
          </Link>
        </Button>
      </PageHeader>

      {errorMessage || !rules ? (
        <EmptyState
          icon={<TriangleAlert />}
          title="Não foi possível carregar as regras de taxa"
          description={errorMessage ?? 'Tente novamente em alguns instantes.'}
          action={
            <Button asChild variant="outline">
              <Link href="/pricing/fees">Tentar novamente</Link>
            </Button>
          }
        />
      ) : (
        <FeeRulesPanel rules={rules} />
      )}
    </div>
  );
}
