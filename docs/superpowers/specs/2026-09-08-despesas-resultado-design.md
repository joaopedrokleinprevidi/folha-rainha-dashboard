# Despesas e Resultado do mês

Data: 2026-09-08 · Status: aprovado, pronto para implementar

## O problema

O motor em `domain/pricing/profit.ts` já calcula, por pedido, `receita líquida − CMV − taxa de
pagamento − comissões − ajustes`. O `PricingService` já agrega isso para um período e compara com o
anterior. Ou seja: **o lucro das vendas existe.**

O que não existe é subtrair dele o custo de manter a loja de pé. Sem isso o painel diz "as vendas
deram R$ 4.200 de lucro" quando o mês fechou em R$ 900.

E existe um segundo problema, que é o que dá valor ao produto: o lojista iniciante **reinveste tudo**.
Ele precisa saber quanto saiu do bolso dele e quanto a loja devolveu — duas perguntas que o lucro do
mês, sozinho, não responde.

## O que muda para quem usa

Uma tela nova em *Dinheiro › Resultado*, com três blocos.

**1. O que a loja rendeu no mês** (competência)

```
Receita líquida                R$ 12.480,00
− Quanto te custou o que vendeu  R$ 4.100,00
− Taxas de pagamento             R$   412,00
− Comissões de parceiros         R$   280,00
─────────────────────────────────────────────
Lucro das vendas               R$  7.688,00   ← já existe hoje
− Gastos do mês                R$  2.033,90
− Meu salário                  R$  1.500,00
─────────────────────────────────────────────
RESULTADO DO MÊS               R$  4.154,10
```

Pode ser negativo, e negativo não é erro.

**2. Dinheiro que entrou e saiu** (o que de fato passou)

Inclui compra de mercadoria e aportes, que não entram no bloco 1. **Não** se chama "fluxo de caixa" e
não promete bater com extrato bancário: não existe `settledAt` no schema — `Order.paidAt` é aprovação
do pagamento, não crédito na conta.

**3. Meu bolso e a loja** — três números independentes, sem prometer que somam

```
Você já pôs                                    R$ 3.000,00
Você já tirou                                  R$   450,00
Seu dinheiro que ainda está em camiseta        R$ 1.820,00
  ↳ 12 peças sem custo cadastrado, fora desta conta
```

O terceiro número é o que transforma um vermelho de −R$ 1.500 em *"você não perdeu, virou estoque"*.

## As quatro decisões difíceis

### 1. Compra de mercadoria não é gasto do mês

Comprar R$ 2.000 de camisetas **não** reduz o resultado: esse custo entra como CMV quando a peça
vende. Contá-lo como despesa seria contar duas vezes.

E o tratamento **não é escolha do operador** — é propriedade travada da categoria. `COMPRA_MERCADORIA`
e `FRETE_COMPRA` nunca afetam o resultado; todas as outras sempre afetam. Uma flag por lançamento
transferiria para o operador uma decisão contábil que ele não tem como acertar.

### 2. O risco que isso cria, e a defesa obrigatória

A regra acima só é verdade **se o `costPrice` estiver preenchido**. `ProductVariant.costPrice` é
opcional e o motor faz `cogs = input.cogs ?? 0`. Então:

> Compra R$ 2.000 de camisetas → categoria correta (só caixa) → nunca cadastra o custo → vende tudo →
> **CMV entra como ZERO**. O painel mostra lucro de R$ 1.500 quando o real é −R$ 500.

O custo desaparece das **duas** telas. Errar para cima é muito pior que errar para baixo: o operador
reinveste, precifica e retira dinheiro em cima de um número que o parabeniza. E é o erro **mais
provável**, porque esquecer de cadastrar custo é mais comum que lançar despesa duas vezes.

Defesa, que não é enfeite:

- Enquanto `costCoverage` do período não for `COMPLETE`, o resultado aparece marcado como
  **estimativa otimista**, com a contagem exata (*"14 das 60 peças que você vendeu estão sem custo
  cadastrado"*) e link para preencher.
- Conferência no fechamento: *"você comprou R$ 3.000 de mercadoria e o custo do que vendeu registrou
  R$ 0"*.
- No bloco 3, peças sem custo aparecem como **contagem separada**, nunca avaliadas a preço de venda —
  avaliar a preço de venda credita margem não realizada e faz a loja parecer criar dinheiro.

### 3. Dois eixos, não um `kind`

Como o dinheiro sai e em quantos meses o gasto conta são **independentes**:

| Campo | Alimenta | Valores |
| --- | --- | --- |
| `recurrence` | as duas telas | `ONE_OFF` · `MONTHLY` |
| `recognitionMonths` | só o resultado | 1 (padrão) ou N |
| parcelas | só o dinheiro | N linhas com vencimento próprio |

Isso resolve a máquina de estampar de R$ 3.600 de graça: **mesmo resultado** no cartão em 12x ou no
Pix à vista (`recognitionMonths: 12`), e só o caixa difere. Sem depreciação — ela não gera dedução no
Simples e produz um número que o operador não confere contra nada.

Parcelas são **materializadas** como N linhas, cada uma com sua data. Permite adiantar, atrasar e
pagar valor diferente na última, e *"faltam 8 de 12"* vira um `COUNT`.

### 4. Pró-labore é despesa, e a escolha vale 80% do número

Vendas rendem R$ 1.500 e ele tira R$ 1.200. Como despesa, o resultado é **R$ 300** — o negócio empata
e paga o dono. Como retirada, é R$ 1.500, e esconde que R$ 1.200 daquilo é salário que ele não cobrou
de si.

O motivo prático é a precificação: se o trabalho dele é de graça, a margem por camiseta é ficção — ele
vende a R$ 45 achando que lucra R$ 25, quando R$ 25 pagam 40 minutos de estampar, embalar e postar.

Implementação: **um valor fixo** em `Store.ownerMonthlySalary`, definido uma vez, que existe **só no
resultado** — nunca materializado como saída de dinheiro. O caixa é movido apenas pela retirada real.
Campo zerado → o resultado avisa que o trabalho dele não está sendo contado.

### 5. "A loja já se pagou?" morre

Lucro acumulado contra aporte acumulado compara competência com caixa, e pode responder "sim" com
100% do lucro parado em estoque e zero de volta no bolso. Viram os três números independentes do
bloco 3, cada um conferível contra algo real, e **nenhuma promessa de que somam**.

## Modelo de dados

```prisma
/// O tratamento de cada categoria é travado, não escolhido: as duas que não
/// reduzem o resultado já são contadas como CMV quando a peça vende, e deixar
/// isso a cargo do operador garante contagem dupla.
enum ExpenseCategory {
  PESSOAS
  FERRAMENTAS
  INSUMOS
  MARKETING
  EQUIPAMENTO
  IMPOSTOS
  /// Frete para MANDAR pro cliente. Afeta o resultado.
  FRETE_ENVIO
  /// Mercadoria para revenda. Só caixa — vira CMV quando a peça vende.
  COMPRA_MERCADORIA
  /// Frete pago para RECEBER mercadoria. Pertence ao custo da peça.
  FRETE_COMPRA
  OUTROS
}

enum ExpenseRecurrence {
  ONE_OFF
  MONTHLY
}

/// De onde a linha veio. As automáticas são somente leitura na interface.
enum ExpenseSource {
  MANUAL
  META_ADS
}

model Expense { ... }          // ver implementação
model CapitalMovement { ... }  // APORTE | RETIRADA
```

`Store` ganha `ownerMonthlySalary Decimal?`.

## Arquitetura

Regra pura em `domain/finance/`, sem Nest e sem Prisma — mesma disciplina de `domain/pricing/profit.ts`:

| Arquivo | Responsabilidade |
| --- | --- |
| `domain/finance/expenses.ts` | `affectsResult()`, `recognizedInMonth()`, `activeInMonth()` |
| `domain/finance/result.ts` | `monthResult()`, `capitalPosition()` |

Módulo `modules/finance/` com `expenses.service.ts` (CRUD), `capital.service.ts` (CRUD),
`result.service.ts` (o read model, que injeta `PricingService` e reaproveita `ProfitBreakdown` em vez
de recalcular).

O mês é **sempre** o mês calendário no fuso da loja, via o mesmo `resolveDateRange` que o
`goal.service.ts` usa — para o resultado e o dashboard nunca discordarem sobre o que é "este mês".

## A costura com o Meta Ads

`Expense.source` já prevê `META_ADS`. Quando a integração entrar, o gasto diário vira despesa
`MARKETING` automática e não editável à mão. É por isso que despesas vem primeiro.

## Fora de escopo (YAGNI, declarado)

Depreciação · fechamento de mês · DRE formal · plano de contas · centro de custo · conciliação
bancária · medidor de teto do MEI · ponto de equilíbrio como piso da meta · custo fixo rateado por
peça (o denominador é o volume do mês, então o número sobe nos meses fracos e sugere aumentar preço
exatamente quando a demanda pede o contrário) · card de conferência da maquininha (extrato e sistema
medem bases incomparáveis) · cálculo de imposto por regime.

## Pendente, com dono

**Devolução** é a maior contagem-zero do sistema: um pedido `REFUNDED` desaparece de tudo e leva o CMV
da peça que foi estampada e enviada. Não entra aqui: mexer nisso toca
`REVENUE_PAYMENT_STATUSES`, que move faturamento, meta, ticket médio, clientes e dead-stock de uma
vez. Escopo próprio, depois desta feature.

**Congelar o custo no item do pedido** também fica para depois — decidido em conjunto com a regra de
custo. Ver `2026-09-08-regra-de-custo-design.md`.
