# Folha Rainha — Dashboard

Painel de gestão para a [Loja Folha Rainha](https://lojafolharainha.com.br) — camisetas, canecas,
garrafas e porta guias de Umbanda e Santo Daime. Ele sincroniza catálogo, pedidos e clientes da
plataforma de e-commerce da loja e responde, num só lugar, as perguntas que o dono da loja faz todo
dia: quanto entrou, o que vendeu, quem comprou e o que está acabando no estoque.

É um produto de operador, não de desenvolvedor: uma pessoa faz login, olha o período, ajusta um preço
ou um estoque e fecha. Toda a interface é em português do Brasil.

---

## As telas

![Visão geral do período: faturamento, pedidos, ticket médio e unidades](dashboard.png)

| Pedidos | Estoque |
| --- | --- |
| ![Lista de pedidos com filtros](orders.png) | ![Estoque ordenado por urgência](inventory.png) |

| Detalhe do produto | Integrações |
| --- | --- |
| ![Detalhe do produto com variantes](product-detail.png) | ![Tela de integrações](integrations.png) |

Também com [tema escuro](dark.png), [catálogo](products.png) e [login](login.png).

---

## Arquitetura em uma olhada

O núcleo do sistema **não sabe que a Nuvemshop existe**. Ele fala apenas em entidades canônicas
(`CanonicalProduct`, `CanonicalOrder`, `CanonicalCustomer`) e em um contrato, `EcommerceAdapter`.
Quem traduz a plataforma para esse contrato é o adapter — e ele é a única parte do código autorizada
a conhecer endpoints, nomes de campos e formatos de payload de uma plataforma específica.

```
┌──────────────────────────────────────────────────────────────────────┐
│  apps/web — Next.js 16, Server Components                            │
│  Nunca chama a plataforma. Só chama a nossa API, via apiFetch().     │
└──────────────────────────────┬───────────────────────────────────────┘
                               │ HTTP + cookie de sessão (httpOnly)
┌──────────────────────────────▼───────────────────────────────────────┐
│  apps/api — NestJS 11                                                │
│                                                                      │
│   src/modules/*            products · orders · customers · inventory │
│   O NÚCLEO                 analytics · sync · stores · auth          │
│        │                                                             │
│        │ fala em entidades canônicas e modelos Prisma normalizados   │
│        ▼                                                             │
│   src/domain/ecommerce/*   CanonicalProduct · CanonicalOrder ·       │
│                            isRevenueOrder() · Page<T> · StockLevel   │
│        ▲                                                             │
│        │ implementa                                                  │
│   src/integrations/ecommerce/ecommerce-adapter.interface.ts          │
│        ▲                                                             │
│ ═══════╪═════════════ A FRONTEIRA ══════════════════════════════════ │
│        │                                                             │
│   src/integrations/nuvemshop/*                                       │
│   O ADAPTER — único lugar do repositório que conhece a Nuvemshop     │
└──────────────────────────────┬───────────────────────────────────────┘
                               │
                    api.tiendanube.com/{versão}/{loja}
```

**A regra, escrita por extenso:** nada dentro de `src/modules/` ou `src/domain/` pode importar de
`src/integrations/nuvemshop/` — com uma única exceção, deliberada e confinada: o módulo
`src/modules/integrations/`, que é a fiação entre o núcleo e o mundo. São três arquivos, e nenhum
deles contém regra de negócio:

| Arquivo | O que importa | Como usa |
| --- | --- | --- |
| `integrations.service.ts` | `NuvemshopAdapterFactory`, `NuvemshopAuthService` | só dentro de `switch (store.platform)` |
| `integrations.module.ts` | `NuvemshopModule` | registro de DI |
| `webhooks.controller.ts` | `NuvemshopWebhookVerifier`, `NUVEMSHOP_HMAC_HEADER` | uma rota por plataforma |

Um `ShopifyAdapter` entra como um novo `case` naquele switch, um import a mais no módulo e uma rota a
mais no controller de webhooks. Nenhum outro arquivo do núcleo muda.

```bash
# A fronteira, verificável a qualquer momento — só os três arquivos acima podem aparecer:
grep -rln "integrations/nuvemshop" apps/api/src/modules apps/api/src/domain
```

Detalhes de fluxo (sync, webhooks, modelo de dados, simplificações assumidas) estão em
[`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md). Publicação em produção, em
[`docs/DEPLOY.md`](docs/DEPLOY.md).

---

## Stack

| Camada | Tecnologia |
| --- | --- |
| API | NestJS 11, TypeScript 5.7, zod 3 (validação), JWT + cookie httpOnly |
| Banco | PostgreSQL 16, Prisma 6 |
| Web | Next.js 16 (App Router), React 19, Tailwind CSS v4, Radix UI, Recharts, sonner |
| Monorepo | npm workspaces (`apps/*`), Node >= 20 |
| Deploy | Vercel (dois projetos) + Supabase Postgres — ou Docker, via `apps/api/Dockerfile` |

### Layout do monorepo

```
dashboard-lojafolharainha/
├─ docker-compose.yml            Postgres 16 local (mesma major que o Supabase usa)
├─ package.json                  workspaces: apps/* — só scripts, sem dependências
├─ docs/
│  ├─ ARCHITECTURE.md            camadas, modelo de dados, sync, webhooks, trade-offs
│  └─ DEPLOY.md                  Vercel + Supabase, passo a passo
└─ apps/
   ├─ api/                       @folha/api
   │  ├─ Dockerfile              build multi-stage; roda a mesma API numa VPS
   │  ├─ vercel.json             build e roteamento do projeto serverless
   │  ├─ api/index.js            entrypoint da Vercel → require('../dist/vercel.js')
   │  ├─ public/index.html       página estática servida na raiz do domínio da API
   │  ├─ prisma/
   │  │  ├─ schema.prisma        o modelo de domínio — autoritativo
   │  │  ├─ catalog.json         catálogo de produtos usado pelo seed
   │  │  └─ seed.ts              gera a loja de demonstração (determinística)
   │  └─ src/
   │     ├─ main.ts              bootstrap: prefixo /api, CORS, cookies, rawBody
   │     ├─ vercel.ts            adaptador serverless (boota o Nest 1x por instância)
   │     ├─ app.module.ts        registra todos os módulos + o guard global de auth
   │     ├─ domain/ecommerce/    entidades canônicas, paginação, definições de métricas
   │     ├─ infrastructure/      env (zod), PrismaService, CryptoService, pipes e filtros
   │     ├─ integrations/
   │     │  ├─ ecommerce/        EcommerceAdapter — o contrato
   │     │  └─ nuvemshop/        client, mapper, auth, webhooks, adapter
   │     └─ modules/             auth, stores, products, orders, customers,
   │                             inventory, analytics, sync, integrations, health
   └─ web/                       @folha/web
      ├─ middleware.ts           porteiro de sessão (só checa o cookie)
      ├─ app/
      │  ├─ login/               tela de login (Server Action)
      │  └─ (dashboard)/         dashboard, products, orders, customers,
      │                          inventory, settings — cada um com loading.tsx
      ├─ components/             layout, shared, ui (Radix) e um pacote por domínio
      ├─ lib/                    api.ts (apiFetch), format.ts (moeda/data), utils.ts (cn)
      └─ types/api.ts            O CONTRATO DE RESPOSTA — vale para os dois lados
```

---

## Começando

Pré-requisitos: **Node >= 20**, **npm >= 10** e **Docker** (só para o Postgres local).

```bash
# 1. Banco local
docker compose up -d

# 2. Dependências (a partir da raiz — npm workspaces resolve os dois apps)
npm install

# 3. Variáveis de ambiente
cp apps/api/.env.example apps/api/.env
cp apps/web/.env.example apps/web/.env.local

#    Gere os dois segredos e cole no apps/api/.env:
openssl rand -base64 48   # -> JWT_SECRET
openssl rand -hex 32      # -> ENCRYPTION_KEY

# 4. Criar as tabelas a partir do schema
npm run db:push -w @folha/api

# 5. Popular a loja de demonstração
npm run db:seed -w @folha/api

# 6. Subir tudo
npm run dev
```

- API: <http://localhost:3333> · health check em <http://localhost:3333/health>
- Dashboard: <http://localhost:3000>

**Credenciais criadas pelo seed** (são os defaults de `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD`):

```
admin@lojafolharainha.com.br
folharainha2026
```

> **Sobre o `npm run dev`.** Na raiz ele é `npm run dev --workspaces --if-present`, e o npm executa os
> workspaces **em série** — a API sobe em modo watch e segura o terminal, então o web só começaria
> depois que ela parasse. No dia a dia, use dois terminais:
>
> ```bash
> npm run dev:api   # nest start --watch, porta 3333
> npm run dev:web   # next dev, porta 3000
> ```

O seed imprime um resumo do que gerou (produtos, variantes, clientes, pedidos, faturamento,
crescimento) e repete as credenciais no fim. Ele é determinístico e idempotente: só escreve na loja
cujo `externalId` é `demo-folha-rainha`, apagando os dados gerados antes de recriá-los. Uma loja de
verdade, conectada, nunca é tocada — há uma guarda explícita que aborta se a loja resolvida não for a
de demonstração. Reexecutar o seed também **redefine a senha do admin** para `SEED_ADMIN_PASSWORD`.

---

## Variáveis de ambiente

Todas são validadas por zod em `apps/api/src/infrastructure/config/env.ts` no boot. Uma configuração
errada derruba o processo na hora, com a lista do que faltou — nunca silenciosamente na primeira
requisição.

### `apps/api/.env`

| Variável | Obrigatória | Padrão | O que é / como gerar |
| --- | --- | --- | --- |
| `NODE_ENV` | não | `development` | `development` \| `test` \| `production`. Em produção o cookie de sessão vira `Secure` + `SameSite=None`. |
| `PORT` | não | `3333` | Porta HTTP quando roda como processo (ignorada no serverless). |
| `DATABASE_URL` | **sim** | — | Conexão do Postgres. Em produção, a **pooled** (porta 6543, `?pgbouncer=true&connection_limit=1`). |
| `DIRECT_URL` | não | — | Conexão **direta**, sem pooler (porta 5432). O Prisma usa nas migrations — elas não passam pelo pgbouncer. |
| `JWT_SECRET` | **sim** | — | Mínimo 32 caracteres. Assina a sessão. `openssl rand -base64 48` |
| `JWT_EXPIRES_IN` | não | `7d` | Validade do token, no formato do `@nestjs/jwt`. |
| `ENCRYPTION_KEY` | **sim** | — | Exatamente 64 caracteres hex (32 bytes). Criptografa o token da plataforma em repouso (AES-256-GCM). `openssl rand -hex 32` |
| `WEB_APP_URL` | não | `http://localhost:3000` | URL pública do dashboard. Entra no CORS e é o destino do redirect no fim do OAuth. |
| `API_PUBLIC_URL` | não | `http://localhost:3333` | URL pública desta API. Monta a callback do OAuth e a URL de webhook. |
| `EXTRA_CORS_ORIGINS` | não | vazio | Origens extras liberadas no CORS, separadas por vírgula (deploys de preview). |
| `NUVEMSHOP_CLIENT_ID` | não | — | ID do app no Partner Portal. É também o `{app_id}` da URL de autorização. |
| `NUVEMSHOP_CLIENT_SECRET` | não | — | Segredo do app. Usado no token exchange **e** na verificação HMAC dos webhooks. |
| `NUVEMSHOP_APP_CONTACT` | não | `suporte@jkenterprises.com.br` | Contato exigido pela plataforma dentro do `User-Agent`. |
| `NUVEMSHOP_API_VERSION` | não | `2025-03` | Versão da API usada na URL base. |
| `SEED_ADMIN_EMAIL` | não | `admin@lojafolharainha.com.br` | Login criado/atualizado pelo seed. |
| `SEED_ADMIN_PASSWORD` | não | `folharainha2026` | Mínimo 8 caracteres. **O seed re-hasheia a senha a cada execução.** |
| `SEED_ADMIN_NAME` | não | `Administrador` | Nome exibido do usuário do seed. |

As quatro `NUVEMSHOP_*` são opcionais de propósito: sem elas o dashboard sobe, loga e mostra todas as
telas com os dados do seed. A tela de Integrações apenas informa que a plataforma não está
configurada neste ambiente.

> **Nunca rotacione `ENCRYPTION_KEY` sozinho.** Todo ciphertext existente se torna ilegível e cada
> loja precisa ser reconectada.

### `apps/web/.env.local`

| Variável | Obrigatória | Padrão | O que é |
| --- | --- | --- | --- |
| `API_URL` | não | `http://localhost:3333` | Base da API. **Só no servidor** — o navegador nunca fala com a API direto. |
| `NEXT_PUBLIC_APP_NAME` | não | — | Nome exibido do produto. |

---

## Conectando a Nuvemshop

1. **Crie o app** no Partner Portal da Nuvemshop/Tiendanube. Anote o **App ID** (é o
   `NUVEMSHOP_CLIENT_ID`) e o **Client Secret** (`NUVEMSHOP_CLIENT_SECRET`).

2. **Registre a URL de redirecionamento.** A plataforma guarda a redirect URI no próprio portal — ela
   nunca é enviada no pedido de autorização. Cadastre exatamente:

   ```
   {API_PUBLIC_URL}/api/integrations/nuvemshop/callback
   ```

   Local: `http://localhost:3333/api/integrations/nuvemshop/callback`
   Produção: `https://sua-api.vercel.app/api/integrations/nuvemshop/callback`

3. **Marque as permissões** que o app realmente usa. O dashboard chama, e só chama:

   | Recurso | Chamadas que o app faz | Permissão necessária |
   | --- | --- | --- |
   | Loja | `GET /store` | leitura |
   | Produtos | `GET /products`, `GET /products/{id}`, `PUT /products/{id}`, `PUT /products/{id}/variants/{id}` | leitura **e escrita** |
   | Pedidos | `GET /orders`, `GET /orders/{id}` | leitura |
   | Clientes | `GET /customers`, `GET /customers/{id}` | leitura |
   | Cupons | `GET /coupons` | leitura |
   | Webhooks | `GET /webhooks`, `POST /webhooks`, `DELETE /webhooks/{id}` | leitura e escrita |

   Essa é a lista completa — não há outra chamada em `nuvemshop.client.ts`.

   > **Cupons não é opcional.** `sync.service.ts` chama `listCoupons` sempre que o adapter declara
   > `capabilities.coupons` (o da Nuvemshop declara), e os cupons são a base das comissões de
   > parceiro. Sem a permissão, toda sincronização termina como `PARTIAL`, com `coupons: …` na lista
   > de erros — e o livro de comissões nasce vazio sem que nada pareça quebrado.

   No portal os rótulos podem estar em inglês: `read_products` + `write_products`, `read_orders`,
   `read_customers`, `read_coupons`.

   O escopo efetivamente concedido volta no token exchange, é gravado em `StoreConnection.scope` e
   aparece no card da integração em **Configurações › Integrações** — é ali que se confere se o portal
   concedeu o que o app precisa.

4. **Preencha o `.env`** da API com as duas credenciais e reinicie o processo.

5. **Conecte pela interface.** Vá em **Configurações › Integrações** e clique em conectar. O navegador
   é enviado para `https://www.tiendanube.com/apps/{app_id}/authorize?state=…` e volta na callback.
   O que acontece na volta, em ordem:

   - o `state` é validado e consumido de forma atômica (uso único, expira em 10 minutos);
   - o `code` é trocado pelo `access_token` — **o token não expira**, então não existe refresh;
   - o `user_id` da resposta **é o id da loja**, e é ele que vira `Store.externalId`;
   - o token é criptografado (AES-256-GCM) e guardado em `store_connections`, nunca em `stores`;
   - o perfil da loja é lido, os webhooks são registrados em
     `{API_PUBLIC_URL}/api/webhooks/nuvemshop` e a primeira sincronização começa em segundo plano;
   - o navegador volta para o dashboard com `?connected=1` ou com `?error=<código>`
     (`missing_params`, `invalid_state`, `state_already_used`, `expired_state`, `exchange_failed`,
     `connect_failed`).

**Desconectar** (`DELETE /api/integrations/nuvemshop`) remove os webhooks enquanto o token ainda é
legível, apaga o ciphertext e marca a conexão como `DISCONNECTED`. **Todos os dados já sincronizados
permanecem** — o histórico continua navegável, apenas parado no tempo.

---

## Como as métricas são calculadas

A regra do dinheiro mora num arquivo só, `apps/api/src/domain/ecommerce/metrics.ts`, e é importada por
todo mundo que precisa dela — nunca reescrita. As definições abaixo estão reproduzidas *verbatim* de
`METRIC_DEFINITIONS`, e são as mesmas strings que `GET /api/analytics/overview` devolve para serem
exibidas na interface:

| Métrica | Definição |
| --- | --- |
| `revenue` | Soma do total dos pedidos pagos (ou parcialmente pagos) e não cancelados, pela data do pedido. |
| `orders` | Quantidade de pedidos pagos (ou parcialmente pagos) e não cancelados. |
| `averageOrderValue` | Faturamento dividido pela quantidade de pedidos válidos. |
| `unitsSold` | Soma das quantidades de todos os itens dos pedidos válidos. |
| `newCustomers` | Clientes cujo primeiro pedido válido caiu dentro do período. |
| `returningCustomers` | Clientes com pedido no período que já haviam comprado antes. |

O que é um **pedido válido**, em código:

```ts
export const REVENUE_PAYMENT_STATUSES = ['PAID', 'PARTIALLY_PAID'] as const;
export const EXCLUDED_ORDER_STATUSES  = ['CANCELLED'] as const;

export function isRevenueOrder(order) {
  if (EXCLUDED_ORDER_STATUSES.includes(order.status)) return false;
  return REVENUE_PAYMENT_STATUSES.includes(order.paymentStatus);
}
```

Consequências que valem ser ditas em voz alta:

- **A data que conta é `placedAt`**, a data do pedido — não a data do pagamento. Um pedido feito no
  dia 30 e pago no dia 2 aparece no faturamento do dia 30.
- **`AUTHORIZED` não é receita.** Autorizado é reserva; captura é outra coisa.
- **Pedido parcialmente pago conta pelo total.** A plataforma não expõe um valor capturado confiável,
  então contamos o total do pedido. É uma simplificação deliberada, documentada aqui e na interface,
  não um bug.
- **A comparação com o período anterior** é sempre a janela imediatamente anterior, do mesmo tamanho
  (`previousPeriod()`). `changePercent` vem `null` quando não há base (período anterior zerado e valor
  atual maior que zero).
- **O fuso é o da loja** (`Store.timezone`, padrão `America/Sao_Paulo`). O agrupamento por dia, semana
  ou mês é feito no Postgres no fuso da loja, não no do servidor. Exceção declarada: os filtros
  `from` / `to` de `GET /api/orders` são dias **UTC**.

### O que este dashboard **não** calcula

> As três primeiras linhas desta seção afirmavam, até setembro de 2026, que não havia lucro, CMV nem
> margem por produto. O módulo de precificação passou a calcular as três coisas e a seção não foi
> atualizada junto. Está corrigida abaixo.

- **Impostos.** `Order.tax` é sincronizado e mostrado no detalhe do pedido, mas não entra em nenhuma
  agregação. Nada aqui é peça contábil.
- **Custo do frete de envio.** Este é o buraco real da conta de lucro. Com `shippingIsPassThrough`
  **desligado**, o frete cobrado do cliente entra na receita (`profit.ts`, `netRevenue`) e o valor
  pago à transportadora **não é subtraído de nada** — não existe onde registrá-lo. Nesse modo o lucro
  está superestimado em todo pedido que teve envio. Com a opção ligada (o padrão), o frete fica fora
  dos dois lados e a conta fecha.
- **Despesas da loja.** Não existe custo fixo mensal: aluguel, ferramentas, pró-labore, investimento
  em anúncio. O lucro que a tela de Precificação mostra é o lucro **das vendas**, não o resultado do
  mês.
- **Devoluções.** Um pedido `REFUNDED` sai de todas as métricas pela regra de `isRevenueOrder()`, e
  sai retroativamente: a venda desaparece do mês em que aconteceu e leva o CMV com ela, mesmo que a
  peça tenha sido produzida e enviada. `PARTIALLY_REFUNDED` também cai fora inteiro.
- **Atribuição de origem.** Nenhum pedido sabe de onde veio. A API da Nuvemshop não expõe
  `landing_url`, `referring_site` nem `utm_*`, e `Order.channel` só é preenchido à mão num
  lançamento manual.
- **Frete e desconto como linhas próprias.** Eles compõem o total do pedido (o faturamento usa
  `Order.total`, que **inclui** o frete) e aparecem no detalhe, mas não têm métricas separadas.
- **Devoluções parciais.** `PARTIALLY_REFUNDED` não é receita pela regra acima; o valor devolvido não
  é subtraído de nada, porque o pedido inteiro já saiu da conta.
- **Previsões, coortes e LTV.** Fora de escopo no MVP.

---

## Superfície da API

Prefixo global `api` (`main.ts`), com **uma** exceção: `/health` fica fora dele. Todas as rotas exigem
sessão, exceto as marcadas como públicas. Dinheiro sempre sai como `number` em reais; datas, como
strings ISO; o `Decimal` do Prisma nunca cruza a fronteira do serviço.

Toda rota de leitura aceita `?storeId=` opcional. Sem ele, o `StoreScopeService` resolve a loja mais
antiga — que, num deploy single-tenant, é a única.

### Saúde e sessão

| Método | Rota | Para quê |
| --- | --- | --- |
| `GET` | `/health` | **Público.** Status do processo e um `SELECT 1` no banco. |
| `POST` | `/api/auth/login` | **Público.** `{ email, password }` → usuário + token, e grava o cookie `folha_session`. |
| `POST` | `/api/auth/logout` | Limpa o cookie de sessão. |
| `GET` | `/api/auth/me` | Usuário da sessão, relido do banco. |

### Lojas

| Método | Rota | Para quê |
| --- | --- | --- |
| `GET` | `/api/stores` | Lista as lojas com contagens de produtos, pedidos e clientes. |
| `GET` | `/api/stores/current` | A loja em escopo (`?storeId` opcional). |
| `PATCH` | `/api/stores/:id` | Ajusta `lowStockThreshold` — o limiar de "estoque baixo". |

### Catálogo

| Método | Rota | Para quê |
| --- | --- | --- |
| `GET` | `/api/products` | Lista paginada. `page`, `perPage` (máx. 100), `search`, `status`, `stock`, `sort` (`name_asc` \| `name_desc` \| `price_asc` \| `price_desc` \| `updated_desc`). |
| `GET` | `/api/products/:id` | Detalhe: variantes, imagens e desempenho de vendas do produto. |
| `PATCH` | `/api/products/:id` | Edita nome, descrição e status. |
| `PATCH` | `/api/products/:id/variants/:variantId` | Edita preço, preço de comparação, custo, SKU e estoque de uma variante. |

### Pedidos

| Método | Rota | Para quê |
| --- | --- | --- |
| `GET` | `/api/orders` | Lista paginada. `search` (nome, e-mail ou número), `status`, `paymentStatus`, `fulfillmentStatus`, `from`, `to` (dias UTC, inclusivos), `sort` (`placed_desc` \| `placed_asc` \| `total_desc` \| `total_asc`). |
| `GET` | `/api/orders/:id` | Detalhe com itens, endereço, pagamento e rastreio. |

Somente leitura, por decisão de projeto: mudar pagamento ou logística aqui criaria uma segunda fonte
de verdade sobre dinheiro.

### Clientes

| Método | Rota | Para quê |
| --- | --- | --- |
| `GET` | `/api/customers` | Lista paginada, com agregados calculados na leitura. `sort`: `spent_desc` \| `orders_desc` \| `recent` \| `name_asc`. |
| `GET` | `/api/customers/:id` | Perfil + histórico completo de pedidos (até 50, mais recentes primeiro). |

### Estoque

| Método | Rota | Para quê |
| --- | --- | --- |
| `GET` | `/api/inventory` | Variantes ordenadas por urgência (esgotado → baixo → em estoque → sem controle), com um resumo e o `lowStockThreshold` vigente. Filtros: `search`, `level`. |
| `PATCH` | `/api/inventory/:variantId` | Grava a quantidade em estoque de uma variante. |

### Analytics

Todas aceitam `range` (`today`, `yesterday`, `7d`, `30d` — o padrão —, `90d`, `month`, `last_month`,
`year`, `custom`) e, para `custom`, `from` + `to` obrigatórios.

| Método | Rota | Para quê |
| --- | --- | --- |
| `GET` | `/api/analytics/overview` | Faturamento, pedidos, ticket médio e unidades — cada um com valor, período anterior e variação — mais as definições exibidas na interface. |
| `GET` | `/api/analytics/revenue` | Série do faturamento, com a série do período anterior alinhada índice a índice. `granularity`: `day` \| `week` \| `month` (automática quando ausente). |
| `GET` | `/api/analytics/top-products` | Produtos mais vendidos no período. `limit` (padrão 8, máx. 50). |
| `GET` | `/api/analytics/customers` | Novos, recorrentes e o top 5 por valor gasto no período. |

### Integrações e webhooks

| Método | Rota | Para quê |
| --- | --- | --- |
| `GET` | `/api/integrations` | Estado por plataforma: configurada, conectada, escopo, último sync. |
| `GET` | `/api/integrations/sync-runs` | Histórico de sincronizações (`limit`, padrão 20, máx. 100). |
| `POST` | `/api/integrations/nuvemshop/connect` | Cria o `state` e devolve a URL de autorização. `{ redirectTo? }` — só caminho relativo. |
| `GET` | `/api/integrations/nuvemshop/callback` | **Público.** Fim do OAuth. Sempre responde com um redirect para o dashboard. |
| `POST` | `/api/integrations/nuvemshop/sync` | Dispara uma sincronização manual. Responde `202` com o id da execução. `{ full? }` ignora o marcador incremental. |
| `DELETE` | `/api/integrations/nuvemshop` | Desconecta. Remove webhooks, apaga o token, mantém os dados. |
| `POST` | `/api/webhooks/nuvemshop` | **Público.** Entrada de webhooks. HMAC-SHA256 sobre o corpo cru; assinatura inválida → `401`, todo o resto → `200`. |

Os erros seguem um formato único (`AllExceptionsFilter`) e o campo `message` já vem em português,
pronto para ser exibido. O contrato de resposta completo está em `apps/web/types/api.ts` — ele é
autoritativo para os dois lados, e as interfaces dos serviços da API são cópias campo a campo dele.

---

## Como adicionar o Shopify

O trabalho é real, mas é **aditivo**. Nada do núcleo é reescrito.

**O que se cria** (tudo dentro de `apps/api/src/integrations/shopify/`):

1. `shopify.constants.ts` — URL base, versão da API, limites de rate, headers, lista de eventos.
2. `shopify.types.ts` — os payloads da plataforma, tipados. Nunca saem desta pasta.
3. `shopify.mapper.ts` — payload → entidade canônica. Sem imports de Nest e sem Prisma: funções puras.
4. `shopify.client.ts` — HTTP, paginação por cursor, retry, respeito ao rate limit.
5. `shopify.auth.ts` — OAuth, com refresh se a plataforma exigir (a Nuvemshop não exige).
6. `shopify.webhooks.ts` — `WebhookVerifier`: HMAC do corpo cru mais a extração de
   `{ event, store, resource }`.
7. `shopify.adapter.ts` — `implements EcommerceAdapter`, declarando `capabilities` honestas.
8. `shopify.module.ts` + `index.ts` — o módulo Nest e o barril de exportação.

**O que se altera** (três pontos, e só):

9. `apps/api/prisma/schema.prisma` — o enum `Platform` **já tem** `SHOPIFY`. Se um dia precisar de um
   membro novo, é `npx prisma migrate dev --name add_platform_x`.
10. `apps/api/src/modules/integrations/integrations.service.ts` — um `case 'SHOPIFY':` em
    `getAdapter()` e em `isConfigured()`, mais a entrada em `SUPPORTED_PLATFORMS`.
11. `apps/api/src/modules/integrations/integrations.module.ts` — importar o `ShopifyModule`; e uma
    rota `POST /api/webhooks/shopify` no `webhooks.controller.ts`, apontando para o novo verifier.
    A URL já sai certa sozinha: `webhookUrl()` monta `/api/webhooks/${platform.toLowerCase()}`.

**O que explicitamente não muda** — nem uma linha:

```
src/domain/ecommerce/**            entidades, paginação, metrics.ts
src/modules/products/**            lista, detalhe, filtros, ordenações, escrita
src/modules/orders/**
src/modules/customers/**
src/modules/inventory/**
src/modules/analytics/**           incluindo date-range.ts e todo o SQL
src/modules/stores/**
src/modules/sync/**                o motor de sync fala só com AdapterProvider
src/modules/auth/**
src/infrastructure/**
apps/web/**                        o dashboard inteiro
apps/api/prisma/schema.prisma      exceto se o enum Platform precisar de um valor novo
```

O motor de sincronização é a prova de que a fronteira está de pé: `sync.service.ts` declara a própria
abstração (`AdapterProvider`), que o `IntegrationsModule` liga a `IntegrationsService`. Ele não sabe
quantas plataformas existem, nem quais.

---

## Testes

O Jest está configurado em `apps/api/package.json` (`testRegex: "\\.spec\\.ts$"`, `ts-jest`,
`moduleNameMapper` para `src/*`) e roda com `npm test` na raiz ou `npm run test -w @folha/api`. O
diretório `apps/api/test/` está reservado para os testes de ponta a ponta.

Use **ts-jest, nunca `tsx`, para exercitar código do Nest**: o esbuild descarta os metadados
`design:paramtypes` de que a injeção de dependência precisa, e o sintoma é um erro enganoso do tipo
*"argument at index [0] is undefined"*. `nest build` e `nest start` usam o `tsc`; os testes devem
usar o mesmo caminho.

Antes de abrir um PR, o mínimo é:

```bash
npm run typecheck        # tsc --noEmit nos dois workspaces
npm run build            # prisma generate + nest build, depois next build
```

---

## Referência de scripts

### Raiz

| Script | O que faz |
| --- | --- |
| `npm run dev` | Sobe os workspaces em série (veja a nota acima — prefira `dev:api` + `dev:web`). |
| `npm run dev:api` | Só a API, em watch. |
| `npm run dev:web` | Só o dashboard. |
| `npm run build` | Build da API e depois do web. |
| `npm run typecheck` | `tsc --noEmit` nos dois workspaces. |
| `npm test` | Testes da API. |
| `npm run db:generate` | Gera o Prisma Client. |
| `npm run db:migrate` | `prisma migrate dev` — cria e aplica uma migration. |
| `npm run db:push` | `prisma db push` — empurra o schema sem gerar migration (desenvolvimento). |
| `npm run db:seed` | Popula a loja de demonstração. |
| `npm run db:studio` | Abre o Prisma Studio. |

### `apps/api`

Além dos acima (os `db:*` são os mesmos): `start` (`node dist/main.js`), `vercel-build`
(`prisma generate && nest build`), `db:deploy` (`prisma migrate deploy`, para produção), `db:reset`
(`prisma migrate reset --force`, **apaga o banco**) e `test:watch`.

### `apps/web`

`dev`, `build`, `start`, `lint`, `typecheck`.

---

## Licença

Projeto privado, sob encomenda da Loja Folha Rainha.
