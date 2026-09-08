# Regra de custo por produto e categoria

Data: 2026-09-08 · Status: aprovado, pronto para implementar

## O problema

Hoje o custo de um produto é **um número opaco**: `ProductVariant.costPrice`, uma coluna por variação,
preenchida à mão na tela `/pricing/costs`.

Não dá para dizer *"camiseta = R$ 18 de tecido + R$ 7 de estampa + R$ 2 de embalagem"*. E não existe
absolutamente nada por categoria: se a embalagem encarecer, são 300 variações reabertas na mão.

As três coisas configuráveis que existem hoje:

| O quê | Onde | Escopo |
| --- | --- | --- |
| Custo por variação | `ProductVariant.costPrice` | uma variação |
| Regra de taxa de pagamento | `PaymentFeeRule` | a loja |
| Ajuste avulso | `OrderAdjustment` | um pedido |

O `OrderAdjustment` já aceita `productId` e `variantId` — a intenção de custo por produto está
insinuada no schema, só nunca virou regra automática.

## O que muda

Um CRUD de `CostRule` em *Dinheiro › Precificação › Regras de custo*, com **escopo** e resolução por
especificidade:

| Campo | Valores |
| --- | --- |
| escopo | `STORE` · `CATEGORY` · `PRODUCT` · `VARIANT` |
| valor | percentual sobre o preço **ou** valor fixo por unidade |
| vigência | `startsOn` / `endsOn` |
| ordem | `priority`, `isActive` |

Exemplo real da loja:

```
Embalagem            CATEGORIA "Canecas"     R$ 3,50/un
Estampa              CATEGORIA "Camisetas"   R$ 7,00/un
Royalty da arte      PRODUTO "Ogum"          8% do preço
Frete do fornecedor  LOJA (todas)            R$ 1,20/un
```

Cadastrou uma vez, vale para **toda** venda daquele produto. E entra como **linha própria** no
resultado, não somada no CMV, para dar para olhar e dizer "estampa me custou R$ 340 esse mês".

## Duas coisas que o projeto já tem e que isso reaproveita

**1. Categoria já existe.** `Product.categories` é `String[]`, sincronizado da plataforma. Caneca,
camiseta, garrafa e porta-guias já estão lá. Nenhuma taxonomia nova.

**2. A resolução por especificidade já existe e funciona.** `resolveFeeRule()` em
`domain/pricing/profit.ts` desempata por `priority` e depois por especificidade. A `CostRule` copia
essa mecânica descaradamente:

```
VARIANT  ganha de  PRODUCT  ganha de  CATEGORY  ganha de  STORE
```

Empate no escopo → maior `priority` ganha.

Decisão deliberada: regras de escopos **diferentes não somam**, a mais específica **substitui**. Somar
faria "embalagem da loja" + "embalagem da categoria" cobrarem duas vezes pela mesma caixa, e é o tipo
de erro que ninguém percebe olhando o total.

## A decisão sobre retroatividade

Escolhida: **vigência agora, congelar depois.**

Cada regra tem `startsOn` / `endsOn`. Mudou o valor da embalagem de R$ 3,50 para R$ 4,20? A regra
antiga encerra, a nova começa. O lucro de agosto continua usando R$ 3,50 — para sempre. Na tela isso
aparece como *"alterar valor a partir de [mês]"*; o operador não vê a mecânica.

**A ressalva, declarada e não escondida:** isso **não** conserta o `costPrice` da variação, que
continua sendo um número mutável. Editar o custo de uma variação ainda reescreve o lucro de meses
fechados. Fica documentado no README e na tela.

Congelar o custo unitário em `OrderItem` é o jeito contábil correto e conserta os dois de uma vez —
mas exige backfill dos pedidos antigos com o custo de **hoje**, e um custo ainda vazio congelaria
vazio, tornando o histórico irrecuperável. Por isso vem **depois** que a cobertura de custo estiver
boa. Escopo próprio.

## Modelo de dados

```prisma
enum CostRuleScope {
  STORE
  CATEGORY
  PRODUCT
  VARIANT
}

enum CostRuleBasis {
  /// Valor fixo por unidade vendida.
  PER_UNIT
  /// Percentual sobre o preço de venda da unidade.
  PERCENT_OF_PRICE
}

model CostRule { ... }  // ver implementação
```

## Arquitetura

A regra pura vai em `domain/pricing/cost-rules.ts`, ao lado de `profit.ts` e no mesmo estilo: funções
puras, sem Nest e sem Prisma.

- `resolveCostRules(rules, target, date)` — quais regras valem para esta unidade, nesta data
- `computeRuleCosts(rules, unitPrice, quantity)` — quanto elas somam

`ProfitInput` ganha um campo `ruleCosts: number` e `ProfitBreakdown` uma linha `ruleCosts` **própria**,
visível, nunca embutida no CMV.

## Fora de escopo (YAGNI)

Somar regras de escopos diferentes · regra por cliente ou por canal · regra por faixa de quantidade ·
custo em moeda estrangeira · importar regras de planilha · sugerir preço a partir das regras (a tela de
precificação já responde "quanto cobrar" com os dados que tem).

## Correção que vem de brinde

O README dizia que não havia lucro, CMV nem margem por produto — três afirmações falsas desde que o
módulo de precificação entrou. Já corrigido no commit `f72df54`, junto da auditoria de escrita.
