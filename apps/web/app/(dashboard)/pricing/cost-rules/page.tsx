import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';

import { CostRulesPanel } from '@/components/pricing/cost-rules-panel';
import { PageHeader } from '@/components/shared/page-header';
import { Button } from '@/components/ui/button';
import { apiFetch } from '@/lib/api';
import type { CostRule } from '@/types/api';

export const metadata: Metadata = {
  title: 'Regras de custo',
  description:
    'Custos que toda venda de um produto ou categoria carrega, declarados uma vez.',
};

export default async function CostRulesPage() {
  const [rules, categories] = await Promise.all([
    apiFetch<CostRule[]>('/pricing/cost-rules'),
    apiFetch<string[]>('/pricing/cost-rules/categories'),
  ]);

  return (
    <div>
      <PageHeader
        title="Regras de custo"
        description="Embalagem, estampa, royalty: o custo que não cabe num número só por variação."
      >
        <Button variant="outline" size="sm" asChild>
          <Link href="/pricing">
            <ArrowLeft className="size-4" aria-hidden />
            Precificação
          </Link>
        </Button>
      </PageHeader>

      <p className="mb-6 max-w-3xl text-sm text-muted-foreground">
        O custo da variação é um número só — ele não diz &quot;camiseta = R$ 18 de tecido
        + R$ 7 de estampa + R$ 2 de embalagem&quot;, e não conhece categoria. Uma regra
        diz o custo no nível em que ele é verdade, e cada venda passa a carregá-lo como
        linha própria no lucro, nunca embutido no CMV.
      </p>

      <CostRulesPanel rules={rules} categories={categories} />
    </div>
  );
}
