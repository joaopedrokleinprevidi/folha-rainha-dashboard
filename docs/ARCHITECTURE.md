# Arquitetura

Este documento explica **por que** o código está organizado assim. O *o quê* está no
[README](../README.md); aqui ficam as decisões, os fluxos e o preço de cada simplificação assumida.

---

## 1. As camadas

```
┌─ apps/web ─────────────────────────────────────────────────────────────────┐
│  Next.js App Router. Server Components por padrão.                         │
│  Busca dados com apiFetch() no servidor; o navegador nunca fala com a API.  │
│  Mutações são Server Actions em actions.ts, que chamam a API e revalidam.   │
└────────────────────────────────────────────────────────────────────────────┘
                                    │  HTTP · cookie httpOnly folha_session
┌─ apps/api ─────────────────────────▼───────────────────────────────────────┐
│                                                                            │
│  ┌─ HTTP ────────────────────────────────────────────────────────────────┐ │
│  │  Controllers. Validam com zod + ZodValidationPipe, nunca decidem nada. │ │
│  │  Guard global de autenticação. @Public() em exatamente quatro rotas:   │ │
│  │  /health, POST /api/auth/login, a callback do OAuth e o webhook.       │ │
│  └────────────────────────────────┬──────────────────────────────────────┘ │
│                                   │                                        │
│  ┌─ Aplicação (src/modules) ──────▼──────────────────────────────────────┐ │
│  │  products · orders · customers · inventory · analytics                │ │
│  │  stores · sync · integrations · auth · health                         │ │
│  │  Toda regra de negócio vive aqui. Fala Prisma e entidades canônicas.  │ │
│  │  Toda consulta passa por StoreScopeService.                           │ │
│  └────────────────────────────────┬──────────────────────────────────────┘ │
│                                   │                                        │
│  ┌─ Domínio (src/domain/ecommerce) ─────────────────────────────────────┐  │
│  │  Sem Nest, sem Prisma, sem I/O. Tipos e funções puras:               │  │
│  │  entidades canônicas · Page<T> · resolveStockLevel()                 │  │
│  │  metrics.ts — a definição de dinheiro, em um lugar só                │  │
│  └──────────────────────────────────────────────────────────────────────┘  │
│                                                                            │
│  ┌─ Infraestrutura (src/infrastructure) ────────────────────────────────┐  │
│  │  env.ts (zod) · PrismaService · CryptoService · pipe de validação    │  │
│  │  · filtro global de exceções                                          │  │
│  └──────────────────────────────────────────────────────────────────────┘  │
│                                                                            │
│  ═══════════════════════ A FRONTEIRA ════════════════════════════════════  │
│                                                                            │
│  ┌─ Integrações (src/integrations) ─────────────────────────────────────┐  │
│  │  ecommerce/ecommerce-adapter.interface.ts   o contrato               │  │
│  │  nuvemshop/                                 a implementação          │  │
│  │    constants · types · mapper · client · auth · webhooks · adapter   │  │
│  └──────────────────────────────────────────────────────────────────────┘  │
└────────────────────────────────────────────────────────────────────────────┘
```

### A regra, e como ela se sustenta

**Nada em `src/modules/` ou `src/domain/` importa de `src/integrations/nuvemshop/`.**

Três coisas fazem isso ser verdade na prática, e não só na intenção:

1. **As entidades canônicas não são os modelos do Prisma.** `src/domain/ecommerce/entities/index.ts`
   declara os próprios enums em vez de importar de `@prisma/client`. O domínio compila sem cliente de
   banco gerado, o que torna impossível "puxar sem querer" um detalhe de persistência para dentro
   dele. O schema do Prisma espelha exatamente os mesmos valores de string, então o TypeScript quebra
   o build se os dois divergirem.

2. **O motor de sincronização declara a própria dependência.** `sync.service.ts` define
   `abstract class AdapterProvider` no próprio arquivo. Ele não importa do módulo de integrações — é
   o módulo de integrações que, na fiação, faz `{ provide: AdapterProvider, useExisting: IntegrationsService }`.
   A seta de dependência aponta de fora para dentro. O sync não sabe quantas plataformas existem.

3. **A exceção está confinada a um módulo, e ele é fiação.** Só `src/modules/integrations/` importa do
   barril `src/integrations/nuvemshop` — três arquivos, nenhum com regra de negócio:

   - `integrations.service.ts` importa `NuvemshopAdapterFactory` e `NuvemshopAuthService`, e só os usa
     dentro de `switch (store.platform)`. É o único lugar que decide *qual* plataforma é.
   - `integrations.module.ts` importa `NuvemshopModule`: registro de DI, nada mais.
   - `webhooks.controller.ts` importa `NuvemshopWebhookVerifier` e `NUVEMSHOP_HMAC_HEADER` para a rota
     `POST /api/webhooks/nuvemshop`. Uma rota por plataforma é inerente — o header de assinatura e o
     algoritmo são diferentes em cada uma, e a verificação acontece **antes** de sabermos de que loja
     se trata, portanto antes de existir um adapter.

**Como verificar que continua verdade** (só esses três arquivos podem aparecer):

```bash
grep -rln "integrations/nuvemshop" apps/api/src/modules apps/api/src/domain
```

---

## 2. O modelo de dados

`apps/api/prisma/schema.prisma` é autoritativo. Ele modela **o nosso domínio**, não a API de ninguém:
tudo que só faz sentido para uma plataforma vive atrás de `externalId` e de um campo `metadata`
(`Json?`), para que um segundo adapter popule as mesmas tabelas sem exigir migration.

```
User                                     (login do painel; não pertence a loja alguma)

Store ─────1:1──── StoreConnection        (credenciais, em tabela separada)
  │
  ├──1:N── Product ──1:N── ProductVariant
  │            │                 │
  │            └────┐            └────┐    links suaves (SET NULL)
  │                 ▼                 ▼
  ├──1:N── Order ──1:N── OrderItem ───┘
  │           ▲
  ├──1:N── Customer ─┘  (Order.customerId é opcional: pedido de visitante)
  │
  ├──1:N── SyncRun            (histórico de execuções de sincronização)
  └──0:N── WebhookEvent       (trilha de auditoria; storeId opcional)

OAuthState                                (state de uso único do handshake OAuth)
```

### A regra de unicidade: `(storeId, externalId)`

Todo registro espelhado da plataforma carrega o id que ele tem **lá**, em `externalId`, e é único
dentro da loja:

| Modelo | Chave única | Motivo |
| --- | --- | --- |
| `Store` | `(platform, externalId)` | A loja ainda não tem um `storeId` — ela *é* o escopo. `platform` completa a chave. |
| `Product` | `(storeId, externalId)` | |
| `ProductVariant` | `(productId, externalId)` | Escopo pelo produto, que já está preso à loja. |
| `Customer` | `(storeId, externalId)` | |
| `Order` | `(storeId, externalId)` | |

A `Store` já fixa a plataforma, então `storeId + externalId` é globalmente inequívoco sem carregar
`platform` em cada tabela. É isso que torna cada `upsert` da sincronização **idempotente**: reprocessar
o mesmo pedido dez vezes produz exatamente uma linha, e ordem de chegada não importa.

`OrderItem` é a exceção deliberada: não tem chave única, e sim é **apagado e recriado** dentro da
mesma transação do pedido. Ids de item de linha não são estáveis entre plataformas (a Nuvemshop
reaproveita ids em edições, o Shopify renumera), e um pedido tem poucas linhas — apagar e inserir é
mais barato e estritamente idempotente.

### Denormalização proposital em `OrderItem`

`name`, `variantName`, `sku`, `imageUrl`, `unitPrice` e `total` são copiados para a linha do pedido.
Os links `productId` / `variantId` são **suaves** (`onDelete: SetNull`). Isso é o registro histórico
do que foi vendido, por quanto: renomear ou apagar um produto do catálogo não pode reescrever nem
apagar uma venda do ano passado.

### Dinheiro

Todas as colunas monetárias são `Decimal(12,2)`. `Decimal` do Prisma **nunca** sai de um serviço: é
convertido com `Number()` na fronteira, e a API sempre emite `number` em reais. Datas viram strings
ISO. É por isso que `apps/web/types/api.ts` pode declarar `total: number` e `placedAt: string` sem
ressalva alguma.

---

## 3. O fluxo de sincronização

```
disparo                             o que roda
───────────────────────────────────────────────────────────────────────────────
callback do OAuth  (INITIAL)  ─┐
POST .../nuvemshop/sync (MANUAL)├─→ SyncService.startSync()
webhook            (WEBHOOK)  ─┘        │
                                        ▼
                            cria SyncRun { status: RUNNING, resource: 'all' }
                            devolve o id na hora, executa em segundo plano
                                        │
                                        ▼
                            IntegrationsService.getAdapter(storeId)
                            ├─ lê StoreConnection, decifra o token
                            └─ switch (platform) → NuvemshopAdapter
                                        │
                                        ▼
                            resolveUpdatedSince()
                            full=true ou trigger INITIAL/MANUAL → pull completo
                            trigger SCHEDULED/WEBHOOK + lastSyncedAt → incremental
                                        │
        ┌───────────────────────────────┼───────────────────────────────┐
        ▼               ▼               ▼                               ▼
     store          products        customers                        orders
   (perfil)      (+ variantes)   (só se capabilities.customers)   (por último)
        │               │               │                               │
        └───────────────┴───────────────┴───────────────────────────────┘
                                        │
                            cada recurso é isolado: uma falha não
                            derruba os outros; o que já contou, conta
                                        │
                                        ▼
              todos os recursos falharam → FAILED
              algum recurso ou registro falhou → PARTIAL
              nenhum → SUCCESS, e só então store.lastSyncedAt é gravado
```

Detalhes que não são acidentais:

- **Clientes antes de pedidos.** Um pedido consegue apontar para um cliente que já existe, em vez de
  ser gravado com o vínculo nulo.
- **O marcador é o `startedAt` da execução, não o fim.** Qualquer registro alterado *durante* a
  sincronização entra na próxima rodada incremental, em vez de cair no vão entre as duas.
- **O marcador só avança em `SUCCESS`.** Uma execução `PARTIAL` não pode fingir que trouxe tudo.
- **Variantes sumidas do payload são removidas — mas só se o payload trouxe pelo menos uma.** Uma
  resposta truncada nunca esvazia um catálogo. O histórico sobrevive de qualquer forma, porque
  `OrderItem.variantId` é `SET NULL`.
- **Teto de 500 páginas** por recurso, para que um `hasNextPage` defeituoso não vire loop infinito.
- **Uma sincronização por loja.** `findRunningSync()` ignora execuções `RUNNING` com mais de 15
  minutos (processo morto, cold start) e o endpoint manual responde `409` enquanto houver uma viva.
- **Hoje, sincronização manual é sempre completa.** `MANUAL` não é um gatilho incremental; a flag
  `full` do endpoint existe para o dia em que houver um gatilho agendado (veja as simplificações).

---

## 4. O fluxo de webhook

```
POST /api/webhooks/nuvemshop
        │
        ▼
  rawBody (bytes crus, garantidos por rawBody:true no main.ts)
        │
        ▼
  HMAC-SHA256(rawBody, client_secret) vs header x-linkedstore-hmac-sha256
  comparado em tempo constante
        │
        ├─ inválido ─→ grava WebhookEvent { signatureValid:false, FAILED } → 401
        │
        ▼ válido
  grava WebhookEvent { RECEIVED, payload, event, externalId }
        │
        ▼
  { store_id, event, id } → localiza a Store por (platform, externalId)
        │
        ├─ loja desconhecida ─→ IGNORED → 200
        │
        ▼
  despacha (o payload só diz QUAL recurso mudou; o conteúdo é sempre relido da API)
        │
        ├─ app/uninstalled  → marca a conexão DISCONNECTED, apaga o token
        ├─ product/deleted  → arquiva o produto localmente
        ├─ order/*          → SyncService.syncOrder(id)
        ├─ product/*        → SyncService.syncProduct(id)
        └─ qualquer outro   → IGNORED
        │
        ▼
  atualiza o WebhookEvent: PROCESSED | IGNORED | FAILED  → 200
```

Quatro decisões que valem explicação:

- **O corpo cru é obrigatório.** O corpo já parseado perdeu ordem de chaves e espaços em branco; não
  há como reserializá-lo fielmente. `rawBody: true` no `main.ts` é o que torna a verificação possível.
- **O payload nunca é confiado como dado.** Ele é usado apenas para descobrir *qual* id mudou; o
  recurso é relido da plataforma. Assim uma entrega repetida ou fora de ordem não escreve dado velho
  por cima de dado novo.
- **O processamento é inline, não em promessa solta.** A API roda em funções serverless, onde
  trabalho iniciado depois da resposta não tem garantia de execução. Reler um recurso é uma
  requisição só.
- **Quase tudo responde 200.** A plataforma reenvia o que não for 2xx rápido; a linha em
  `WebhookEvent` é a trilha de auditoria, não o status code. A única exceção é assinatura inválida,
  que responde `401` de propósito. `syncOrder` / `syncProduct` **não** criam `SyncRun` — uma linha por
  webhook afogaria o histórico de sincronizações.

---

## 5. Por que estoque é um read model, e não uma tabela

Não existe tabela `inventory`. `GET /api/inventory` é uma projeção sobre `ProductVariant`, montada na
hora, e a classificação vem de uma função pura do domínio:

```ts
resolveStockLevel(stock, stockManaged, lowStockThreshold)
  → 'UNTRACKED' | 'OUT_OF_STOCK' | 'LOW_STOCK' | 'IN_STOCK'
```

O motivo é simples: **toda plataforma que nos interessa guarda o estoque na variante**. Espelhar esse
número numa segunda tabela criaria duas fontes de verdade para a mesma quantidade — e, com webhooks,
sincronizações parciais e edições manuais concorrentes, a divergência não é um risco, é uma questão de
tempo. O bug clássico ("o painel diz 3, a loja diz 0") nasce exatamente aí.

Como read model, a consistência é estrutural:

- A tela de Estoque e a tela de Produtos leem o mesmo número, da mesma coluna.
- O limiar de "estoque baixo" é `Store.lowStockThreshold`, editável em Configurações; mudar de 5 para
  10 reclassifica tudo na próxima leitura, sem migration e sem reprocessamento.
- Os filtros por nível são traduzidos para SQL (`none(out) AND some(low)`, e assim por diante), e não
  aplicados em memória — os totais de paginação continuam corretos.
- O resumo (`outOfStock`, `lowStock`, `inStock`, `untracked`, `totalUnits`, `stockValueAtCost`,
  `stockValueAtPrice`) é calculado com a **mesma** `resolveStockLevel` que classifica as linhas, então
  uma linha e o resumo não têm como discordar.
- O resumo ignora de propósito o filtro `level` (mas respeita `search`): escolher "sem estoque" não
  pode zerar os outros três contadores, já que é do resumo que se escolhe o filtro.

O custo é uma agregação por leitura. Para um catálogo de loja — centenas de variantes, não milhões —
isso é ruído. Se um dia deixar de ser, a saída é uma view materializada no Postgres, não uma segunda
tabela escrita pela aplicação.

---

## 6. Por que o token fica criptografado em outra tabela

`Store` e `StoreConnection` são tabelas separadas, 1:1. O token de acesso mora só na segunda, como
ciphertext AES-256-GCM (`CryptoService`, formato `v1.<iv>.<authTag>.<ciphertext>`, tudo base64url).

**Por que uma tabela separada.** A `Store` é lida o tempo todo: no layout do dashboard, no
`StoreScopeService`, em toda listagem, na resolução de fuso horário. Se o token fosse uma coluna de
`Store`, cada uma dessas leituras precisaria lembrar de excluí-lo do `select` — e bastaria um
`findMany()` sem `select` explícito, um dia distraído, para vazar credencial permanente num corpo de
resposta. Com a separação, o caminho preguiçoso é o caminho seguro: o token só aparece se alguém
escrever `connection: { select: { accessTokenCipher: true } }`, o que é impossível de fazer sem querer.
Nenhum `select` que alimenta uma resposta inclui esse campo; `IntegrationStatus` expõe no máximo
`connection.status` e o `scope`.

**Por que criptografado.** Os tokens da Nuvemshop **não expiram**. Um dump de banco vazado não daria
acesso "até amanhã": daria escrita permanente na loja do cliente, incluindo alterar produtos e preços.
GCM entrega confidencialidade e detecção de adulteração de uma vez; a chave vive só em
`ENCRYPTION_KEY`, fora do banco. Um dump sem a chave é inútil.

**Consequências operacionais.** Rotacionar `ENCRYPTION_KEY` inutiliza todo ciphertext existente e
exige reconectar cada loja — não há caminho de decifração legada. Desconectar grava `''` no campo, o
que `getAdapter()` trata como "não conectado", e mantém 100% dos dados sincronizados.

---

## 7. Simplificações deliberadas

Nenhuma das linhas abaixo é um esquecimento. Cada uma é uma escolha, com o preço de desfazê-la.

| Simplificação | Por que agora | O que custa desfazer |
| --- | --- | --- |
| **Single-tenant.** Um `User` não pertence a nenhuma `Store`; quem responde "qual loja?" é o `StoreScopeService`, que sem parâmetro pega a mais antiga. | O produto é o painel de uma loja. Multi-tenant sem cliente multi-loja é complexidade paga adiantado. | Uma tabela de vínculo `UserStore`, `StoreScopeService.resolve()` passando a validar que o usuário pertence à loja, e o guard carregando essa lista. **A mudança é concentrada em um arquivo**, e é para isso que toda consulta já passa por ele. |
| **Sem sincronização agendada.** O enum tem `SCHEDULED` e a flag `full` existe, mas nada cria uma execução periódica: o dado chega por webhook ou por sincronização manual. | Webhooks cobrem o caso real (mudou lá, chega aqui). Um cron numa função serverless de plano gratuito é caro e frágil. | Registrar `ScheduleModule` (o `@nestjs/schedule` já é dependência) e um `@Cron` chamando `syncStore(id, 'SCHEDULED')` — que **já** é o gatilho incremental, com marcador e tudo. Ou um Vercel Cron batendo num endpoint. Nenhuma outra linha muda. |
| **Escrita não é empurrada para a plataforma ainda.** Salvar preço, estoque ou status grava no nosso banco. O `NuvemshopAdapter` já implementa `updateProduct` e `updateVariant`, e os três caminhos de escrita — produto, variante e estoque — carregam um comentário `PLATFORM PUSH:` no ponto exato onde a chamada entra. | Escrita bidirecional sem fila e sem resolução de conflito é como se perde dado do cliente. Ler bem primeiro. | Chamar o adapter dentro dos serviços (ambos já exportam o service para isso), decidir a política de conflito e tratar falha parcial. O custo real não é o código: é o desenho da reconciliação. |
| **Pedido é somente leitura.** Nenhuma rota altera pagamento ou logística. | Espelhar mudança de status de pagamento criaria uma segunda fonte de verdade sobre dinheiro. | Rotas de escrita + os métodos correspondentes no adapter. Só faz sentido junto com a reconciliação acima. |
| **Pedido parcialmente pago conta pelo total.** | A plataforma não expõe valor capturado confiável. | Uma coluna de valor capturado, preenchida pelo mapper, e `isRevenueOrder()` deixando de ser um predicado booleano para virar "quanto deste pedido é receita". Toca `metrics.ts` e todo o SQL de analytics — mas só isso, porque a regra está em um lugar só. |
| **Sem lucro, margem ou CMV.** `costPrice` existe e alimenta apenas o valor do estoque a custo. | Custo confiável exige custo *no momento da venda*, e essa coluna não existe. | Denormalizar o custo em `OrderItem` no momento da sincronização (o histórico anterior fica sem, irremediavelmente) e novas métricas em `metrics.ts`. |
| **Filtros de data de pedidos são dias UTC**, enquanto o analytics usa o fuso da loja. | A lista de pedidos filtra por "dia", e um dia UTC é previsível e barato em índice. | Uma função: `snapToDay()` em `orders.schemas.ts`. O maquinário de fuso já existe pronto em `analytics/date-range.ts`. |
| **Ordenação por preço custa duas consultas extras.** `price_asc` / `price_desc` não são um `orderBy` do Prisma (a chave é min/max sobre a relação), então o serviço busca os ids, ranqueia com um `groupBy`, fatia a página e só então hidrata. | Uma coluna de preço no produto seria um terceiro lugar guardando o mesmo número, com o mesmo risco de divergência do estoque. | Coluna denormalizada `priceMin`/`priceMax` mantida na sincronização, mais o cuidado de atualizá-la em toda escrita de variante. Troca duas consultas por uma classe inteira de bug. |
| **Sem fila de jobs.** Sincronização em segundo plano é uma promessa não aguardada, protegida por um TTL de 15 minutos em execuções `RUNNING`. | Uma fila exige um worker sempre de pé, o que contradiz o alvo serverless de custo zero. | Redis + BullMQ e um processo worker — que é justamente o momento em que o `Dockerfile` deixa de ser plano B e vira o plano. |
| **Sem migrations versionadas ainda.** O repositório traz `schema.prisma` e `db push`, sem a pasta `prisma/migrations/`. | O schema ainda estava se assentando; `db push` é o caminho certo enquanto isso. | `npx prisma migrate dev --name init` cria a baseline. Faça isso **antes** do primeiro deploy — veja [DEPLOY.md](DEPLOY.md). |
| **Auditoria só de webhook e sincronização.** Não há log de "quem mudou o preço deste produto". | Um operador só, dono da loja. | Uma tabela `AuditLog` e um interceptor nas rotas de escrita. Aditivo, não invasivo. |
