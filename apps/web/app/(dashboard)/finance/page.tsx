import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowLeft, ArrowRight, Package, TriangleAlert } from 'lucide-react';

import { CapitalDialog } from '@/components/finance/capital-dialog';
import { ExpenseDialog } from '@/components/finance/expense-dialog';
import {
  EXPENSE_CATEGORY_LABELS,
  formatMonth,
  stepMonth,
} from '@/components/finance/finance-options';
import { PageHeader } from '@/components/shared/page-header';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { apiFetch, buildQuery } from '@/lib/api';
import { formatCurrency, formatNumber } from '@/lib/format';
import type { Expense, MonthFinance } from '@/types/api';

export const metadata: Metadata = {
  title: 'Resultado do mês',
  description:
    'O que a loja rendeu depois de tudo que ela custou, e quanto do seu dinheiro ainda está lá dentro.',
};

export default async function FinancePage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string }>;
}) {
  const params = await searchParams;
  const query = buildQuery({ month: params.month });

  const [finance, expenses] = await Promise.all([
    apiFetch<MonthFinance>(`/finance/result${query}`),
    apiFetch<Expense[]>(`/finance/expenses${query}`),
  ]);

  const { result, capital, coverage } = finance;
  const progress = monthProgress(finance.month);

  return (
    <div>
      <PageHeader
        title="Resultado do mês"
        description="O lucro das vendas menos o que custou manter a loja de pé."
      >
        <div className="flex flex-wrap items-center gap-2">
          <MonthNav month={finance.month} />
          <CapitalDialog />
          <ExpenseDialog month={finance.month} />
        </div>
      </PageHeader>

      {/* The cost gate. Not decoration: a missing cost is read as zero by the
          engine, so an incomplete catalog makes this whole screen read HIGH —
          and erring high is the direction that gets money reinvested on a
          number that congratulates you. */}
      {coverage.status !== 'COMPLETE' ? (
        <div className="mb-6 flex gap-3 rounded-lg border border-warning/40 bg-warning/10 p-4">
          <TriangleAlert className="mt-0.5 size-5 shrink-0 text-warning" aria-hidden />
          <div className="space-y-1 text-sm">
            <p className="font-medium">
              Este lucro está alto demais — trate como estimativa otimista.
            </p>
            <p className="text-muted-foreground">
              {formatNumber(coverage.variantsWithoutCost)} de{' '}
              {formatNumber(coverage.variantsTotal)} variações estão sem custo
              cadastrado. Custo em branco entra na conta como zero, então tudo que foi
              vendido sem custo aparece como lucro inteiro.
            </p>
            {coverage.goodsPurchased > 0 && coverage.cogsRecorded === 0 ? (
              <p className="text-muted-foreground">
                Você comprou {formatCurrency(coverage.goodsPurchased)} de mercadoria
                neste mês e o custo do que vendeu registrou {formatCurrency(0)}.
              </p>
            ) : null}
            <Link
              href="/pricing/costs"
              className="inline-flex items-center gap-1 font-medium underline-offset-4 hover:underline"
            >
              Cadastrar custos
              <ArrowRight className="size-3.5" aria-hidden />
            </Link>
          </div>
        </div>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        <Card>
          <CardHeader>
            <CardTitle>O que a loja rendeu em {formatMonth(finance.month)}</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="space-y-2 text-sm">
              <Line label="Lucro das vendas" value={result.salesProfit} />
              <Line label="− Gastos do mês" value={-result.expenses} />
              <Line label="− Meu salário" value={-result.ownerSalary} />
              <div className="!mt-4 flex items-baseline justify-between border-t pt-3">
                <dt className="font-medium">Resultado do mês</dt>
                <dd
                  className={`font-display text-2xl ${
                    result.isLoss ? 'text-destructive' : 'text-foreground'
                  }`}
                >
                  {formatCurrency(result.result)}
                </dd>
              </div>
            </dl>

            {/*
              O mês em curso compara parte com inteiro.
              Todo dia 5 o aluguel, as assinaturas e o salário do dono já entraram
              cheios, e a venda tem cinco dias. O resultado é negativo por
              construção no começo de qualquer mês, e sem dizer isso a tela
              parece estar afirmando que a loja está no vermelho.
            */}
            {progress ? (
              <p className="mt-4 rounded-md border border-dashed p-3 text-xs text-muted-foreground">
                <strong className="text-foreground">Mês em curso.</strong> São{' '}
                {progress.elapsed} de {progress.total} dias de venda contra um mês inteiro de
                custo fixo, então este número fica pior no começo do mês e melhora até o
                fim.{' '}
                <Link
                  href={`/finance?month=${stepMonth(finance.month, -1)}`}
                  className="underline underline-offset-4"
                >
                  Ver o mês fechado
                </Link>
                .
              </p>
            ) : null}

            {result.ownerSalaryMissing ? (
              <p className="mt-4 rounded-md border border-dashed p-3 text-xs text-muted-foreground">
                <strong className="text-foreground">Seu salário está em branco.</strong>{' '}
                Enquanto estiver, o resultado trata seu trabalho como se fosse de graça —
                e a margem de cada peça vira ficção.{' '}
                <Link href="/settings" className="underline underline-offset-4">
                  Definir em Configurações
                </Link>
                .
              </p>
            ) : null}

            {/*
              O consolo só vale quando o dinheiro do mês virou mercadoria NESTE
              mês. Antes a condição olhava `capital.inventoryAtCost` — o estoque
              inteiro da loja, acumulado desde sempre — e o imprimia como
              explicação de um prejuízo de um mês só: R$ 325 mil "viraram
              prateleira" num mês em que a loja não comprou um real de
              mercadoria. Consolo que não é verdade é pior que prejuízo.
            */}
            {result.isLoss && coverage.goodsPurchased > 0 ? (
              <p className="mt-3 flex gap-2 rounded-md bg-muted/60 p-3 text-xs">
                <Package className="mt-0.5 size-4 shrink-0" aria-hidden />
                <span>
                  Do que saiu neste mês, {formatCurrency(coverage.goodsPurchased)}{' '}
                  {coverage.goodsPurchased === 1 ? 'foi' : 'foram'} comprar mercadoria — isso
                  não sumiu, virou peça na prateleira e volta como lucro quando vender.
                </span>
              </p>
            ) : null}
          </CardContent>
        </Card>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Meu bolso e a loja</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              {/* Three independent figures. They deliberately do not add up:
                  mixing competência with caixa would answer "já se pagou" with
                  every cent still sitting on a shelf. */}
              <Line label="Você já pôs" value={capital.contributions} />
              <Line label="Você já tirou" value={capital.withdrawals} />
              <Line
                label="Ainda está em mercadoria (a custo)"
                value={capital.inventoryAtCost}
              />
              {capital.inventoryIsPartial ? (
                <p className="text-xs text-muted-foreground">
                  {formatNumber(capital.variantsWithoutCost)} variações sem custo
                  cadastrado ficaram fora desta conta — elas não são avaliadas pelo preço
                  de venda de propósito.
                </p>
              ) : null}
              <p className="border-t pt-3 text-xs text-muted-foreground">
                São três números independentes: cada um confere contra algo real, e
                nenhum deles soma com os outros.
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Dinheiro que entrou e saiu</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <Line label="Entrou (vendas)" value={finance.cashIn} />
              <Line label="Saiu" value={-finance.cashOut} />
              <p className="border-t pt-3 text-xs text-muted-foreground">
                Inclui compra de mercadoria, que não entra no resultado. Não é conciliação
                bancária — a plataforma não informa quando o dinheiro caiu na conta.
              </p>
            </CardContent>
          </Card>
        </div>
      </div>

      <Card className="mt-6">
        <CardHeader>
          <CardTitle>Gastos de {formatMonth(finance.month)}</CardTitle>
        </CardHeader>
        <CardContent>
          {expenses.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">
              Nenhum gasto lançado neste mês.
            </p>
          ) : (
            <ul className="divide-y">
              {expenses.map((expense) => (
                <li key={expense.id} className="flex items-center gap-3 py-3 text-sm">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{expense.description}</p>
                    <p className="text-xs text-muted-foreground">
                      {EXPENSE_CATEGORY_LABELS[expense.category]}
                      {expense.recurrence === 'MONTHLY' ? ' · todo mês' : ''}
                      {expense.installmentCount
                        ? ` · parcela ${expense.installmentIndex} de ${expense.installmentCount}`
                        : ''}
                      {expense.source === 'META_ADS' ? ' · automático' : ''}
                    </p>
                  </div>
                  {/*
                    O valor em destaque é o que ESTE mês levou, e a legenda diz
                    por que ele difere do valor cheio quando difere. Sem isso, um
                    ensaio de R$ 1.800 reconhecido em seis meses imprimia
                    R$ 1.800 aqui enquanto o cabeçalho contava R$ 300, e a lista
                    somava R$ 1.500 mais que o total — quem conferisse na
                    calculadora achava um erro que não existia.

                    São três casos, e cada um mostra um número diferente:
                    o gasto do mês (o normal), o gasto de OUTRO mês que só saiu
                    do bolso agora — o DAS vence no dia 20 do mês seguinte — e a
                    compra de mercadoria, que saiu inteira mas não é gasto: ela
                    virou peça na prateleira.
                  */}
                  <div className="text-right">
                    <p className="font-medium">{formatCurrency(headlineAmount(expense))}</p>
                    <ExpenseNote expense={expense} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

/**
 * O número que a linha mostra em destaque.
 *
 * Nunca `amount` cru: o que interessa é o que este mês levou. Quando o mês não
 * reconhece nada mas o dinheiro saiu — a parcela de imposto do mês passado que
 * vence agora —, o destaque é o caixa, porque foi ele que aconteceu.
 */
function headlineAmount(expense: Expense): number {
  if (!expense.affectsResult) return expense.amount;
  if (expense.recognizedThisMonth === 0 && expense.cashThisMonth !== 0) {
    return expense.cashThisMonth;
  }
  return expense.recognizedThisMonth;
}

/** Por que o número em destaque não é o valor cheio do gasto. */
function ExpenseNote({ expense }: { expense: Expense }) {
  if (!expense.affectsResult) {
    return <p className="text-xs text-muted-foreground">não é gasto do mês</p>;
  }

  if (expense.recognizedThisMonth === 0 && expense.cashThisMonth !== 0) {
    return (
      <p className="text-xs text-muted-foreground">
        saiu agora, é gasto de{' '}
        {expense.competenceMonth ? formatMonth(expense.competenceMonth) : 'outro mês'}
      </p>
    );
  }

  if (expense.recognitionMonths > 1 && expense.recognizedThisMonth !== expense.amount) {
    return (
      <p className="text-xs text-muted-foreground">
        {formatCurrency(expense.amount)} divididos em {expense.recognitionMonths} meses
      </p>
    );
  }

  return null;
}

/**
 * Quantos dias do mês já correram, e null quando o mês já fechou.
 *
 * Compara o mês pedido com HOJE em UTC de propósito: a diferença de fuso muda a
 * contagem em um dia perto da virada, e um dia a mais ou a menos aqui não muda a
 * frase — o que mudaria é afirmar "mês em curso" sobre um mês que já terminou.
 */
function monthProgress(month: string): { elapsed: number; total: number } | null {
  const [year, index] = month.split('-').map(Number);
  if (!year || !index) return null;

  const today = new Date();
  if (today.getUTCFullYear() !== year || today.getUTCMonth() + 1 !== index) return null;

  return {
    elapsed: today.getUTCDate(),
    total: new Date(Date.UTC(year, index, 0)).getUTCDate(),
  };
}

function Line({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="tabular-nums">{formatCurrency(value)}</dd>
    </div>
  );
}

function MonthNav({ month }: { month: string }) {
  return (
    <div className="flex items-center gap-1">
      <Button variant="outline" size="sm" asChild>
        <Link href={`/finance?month=${stepMonth(month, -1)}`} aria-label="Mês anterior">
          <ArrowLeft className="size-4" aria-hidden />
        </Link>
      </Button>
      <span className="min-w-36 px-2 text-center text-sm font-medium">
        {formatMonth(month)}
      </span>
      <Button variant="outline" size="sm" asChild>
        <Link href={`/finance?month=${stepMonth(month, 1)}`} aria-label="Próximo mês">
          <ArrowRight className="size-4" aria-hidden />
        </Link>
      </Button>
    </div>
  );
}
