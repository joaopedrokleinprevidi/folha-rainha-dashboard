# Deploy — Vercel + Supabase

Publicação do dashboard inteiro em plano gratuito: **dois projetos na Vercel** (API e web, do mesmo
repositório) e **um Postgres no Supabase**. No fim há a rota de fuga: o mesmo backend, sem alteração,
rodando em contêiner numa VPS.

Ordem importa — as duas aplicações precisam saber a URL uma da outra, então há um deploy inicial e um
ajuste de variáveis depois. O roteiro abaixo já está nessa ordem.

---

## Passo 0 — Antes de tudo: crie a baseline de migrations

O repositório versiona `schema.prisma`, mas **ainda não tem** a pasta `prisma/migrations/`; o
desenvolvimento local usa `prisma db push`. Produção precisa de migrations versionadas, senão
`prisma migrate deploy` não terá o que aplicar.

Rode isto **uma vez**, na sua máquina, com o Postgres local no ar:

```bash
docker compose up -d
cd apps/api
npx prisma migrate dev --name init
```

Isso cria `apps/api/prisma/migrations/<timestamp>_init/`. **Commite essa pasta.** Daí em diante, cada
mudança de schema é um `npx prisma migrate dev --name <o_que_mudou>` commitado junto com o código.

> Alternativa aceitável para o primeiro deploy, se você quiser publicar antes de organizar as
> migrations: aplicar o schema direto com `prisma db push` apontando para a `DIRECT_URL` do Supabase.
> Funciona, mas você fica sem histórico de schema. Prefira a baseline.

---

## Passo 1 — Supabase

1. Crie um projeto em <https://supabase.com/dashboard>. Região: **South America (São Paulo)**, para
   ficar perto de quem usa. Guarde a senha do banco — ela aparece uma vez só.

2. Em **Project Settings › Database › Connection string**, pegue **as duas** strings. Elas diferem na
   porta, e a diferença é a parte importante:

   | | Porta | Vai para | Para quê |
   | --- | --- | --- | --- |
   | **Pooled** (Transaction pooler, pgbouncer) | `6543` | `DATABASE_URL` | Todo o tráfego da aplicação |
   | **Direct** | `5432` | `DIRECT_URL` | Migrations do Prisma |

3. Monte os dois valores assim:

   ```bash
   # DATABASE_URL — pooled, com os dois parâmetros obrigatórios
   postgresql://postgres.<ref>:<SENHA>@aws-0-sa-east-1.pooler.supabase.com:6543/postgres?pgbouncer=true&connection_limit=1

   # DIRECT_URL — conexão direta, sem pooler
   postgresql://postgres.<ref>:<SENHA>@aws-0-sa-east-1.pooler.supabase.com:5432/postgres
   ```

   Substitua `<ref>` e `<SENHA>` pelos valores do seu projeto, e confira o host exato no painel — ele
   varia por região. Se a senha tiver caracteres especiais, faça URL-encode (`@` → `%40`, e assim por
   diante).

### Por que duas strings

**Migrations do Prisma não passam por pgbouncer.** O pgbouncer em modo *transaction* multiplexa
conexões: cada transação pode cair num backend diferente, e nada de estado de sessão sobrevive entre
elas. Migrations dependem justamente disso — advisory locks para garantir que dois deploys simultâneos
não apliquem a mesma migration duas vezes, e comandos DDL preparados. Rodar `migrate deploy` pelo
pooler trava ou falha com erros obscuros de *prepared statement*.

`?pgbouncer=true` diz ao Prisma para desativar prepared statements no runtime, e
`connection_limit=1` mantém uma conexão por instância serverless — em ambiente que escala para dezenas
de instâncias frias, é isso que impede de estourar o limite de conexões do plano gratuito.

O `schema.prisma` já está preparado:

```prisma
datasource db {
  provider  = "postgresql"
  url       = env("DATABASE_URL")   // pooled
  directUrl = env("DIRECT_URL")     // direto, usado pelas migrations
}
```

---

## Passo 2 — Projeto da API na Vercel

**New Project** → importe o repositório → configure:

| Campo | Valor |
| --- | --- |
| Project Name | `folha-rainha-api` (ou o que preferir) |
| **Root Directory** | `apps/api` |
| Framework Preset | **Other** |
| Build / Output / Install Command | **deixe em branco** — vêm do `apps/api/vercel.json` |
| Node.js Version | **22.x** |

**Ligue "Include source files outside of the Root Directory in the Build Step".** É npm workspaces: o
`package-lock.json` e a declaração `workspaces` vivem na raiz do repositório, e sem essa opção a
instalação de dependências falha.

O `apps/api/vercel.json`, já commitado, define tudo o mais:

```json
{
  "buildCommand": "npm run vercel-build",     // prisma generate && nest build
  "outputDirectory": "public",                 // a página estática de /
  "installCommand": "npm install",
  "framework": null,
  "functions": { "api/index.js": { "maxDuration": 60, "memory": 1024 } },
  "rewrites": [{ "source": "/(.*)", "destination": "/api/index" }]
}
```

Ou seja: tudo que chega é reescrito para a função `api/index.js`, que faz
`require('../dist/vercel.js')` — o Nest compilado pelo `tsc`. A compilação **não** pode ser feita pelo
bundler da Vercel: o esbuild não emite os metadados `design:paramtypes` de que a injeção de dependência
do Nest depende, e a aplicação subiria quebrada com um erro enganoso. É por isso que o build roda
`nest build` antes, e o entrypoint só carrega o resultado.

Não faça deploy ainda — configure as variáveis primeiro (Passo 4).

---

## Passo 3 — Projeto do dashboard na Vercel

**New Project** → o **mesmo** repositório → configure:

| Campo | Valor |
| --- | --- |
| Project Name | `folha-rainha-web` |
| **Root Directory** | `apps/web` |
| Framework Preset | **Next.js** (detectado automaticamente) |
| Build / Install Command | padrão (`next build`) |
| Node.js Version | **22.x** |

Também aqui, **ligue "Include source files outside of the Root Directory"**.

---

## Passo 4 — Variáveis de ambiente

Gere os segredos uma vez, localmente, e guarde num cofre:

```bash
openssl rand -base64 48   # JWT_SECRET
openssl rand -hex 32      # ENCRYPTION_KEY  (exatamente 64 caracteres hex)
```

### Projeto `folha-rainha-api`

| Variável | Valor | Ambientes |
| --- | --- | --- |
| `DATABASE_URL` | a string **pooled** (6543, com `?pgbouncer=true&connection_limit=1`) | Production, Preview |
| `DIRECT_URL` | a string **direta** (5432) | Production, Preview |
| `JWT_SECRET` | o `openssl rand -base64 48` | Production, Preview |
| `ENCRYPTION_KEY` | o `openssl rand -hex 32` | Production, Preview |
| `WEB_APP_URL` | `https://folha-rainha-web.vercel.app` — o domínio do **outro** projeto | Production, Preview |
| `API_PUBLIC_URL` | `https://folha-rainha-api.vercel.app` — o domínio **deste** projeto | Production, Preview |
| `EXTRA_CORS_ORIGINS` | domínios extras liberados no CORS, separados por vírgula (opcional) | Preview |
| `NUVEMSHOP_CLIENT_ID` | App ID do Partner Portal | Production |
| `NUVEMSHOP_CLIENT_SECRET` | Client Secret do Partner Portal | Production |
| `NUVEMSHOP_APP_CONTACT` | e-mail de contato que vai no `User-Agent` | Production |
| `NUVEMSHOP_API_VERSION` | `2025-03` (ou omita e use o padrão) | Production |
| `SEED_ADMIN_EMAIL` | o login do dono da loja | Production |
| `SEED_ADMIN_PASSWORD` | uma senha forte, **não** o padrão do exemplo | Production |
| `SEED_ADMIN_NAME` | nome exibido | Production |

`NODE_ENV` **não deve ser definido à mão** — a Vercel já o entrega como `production`. Ele é o que faz o
cookie de sessão virar `Secure` + `SameSite=None`, obrigatório porque dashboard e API estão em domínios
diferentes. `PORT` é ignorado no serverless.

As variáveis `SEED_*` só existem para o script de seed; a API em si nunca as usa em runtime.

### Projeto `folha-rainha-web`

| Variável | Valor | Ambientes |
| --- | --- | --- |
| `API_URL` | `https://folha-rainha-api.vercel.app` — sem barra no fim | Production, Preview |
| `NEXT_PUBLIC_APP_NAME` | `Folha Rainha` | Production, Preview |

`API_URL` **não** tem prefixo `NEXT_PUBLIC_` de propósito: só o servidor do Next fala com a API. O
navegador nunca vê essa URL, e o token de sessão nunca chega ao JavaScript do cliente.

### O ovo e a galinha

Você precisa dos domínios para preencher `WEB_APP_URL`, `API_PUBLIC_URL` e `API_URL`, mas só tem os
domínios depois do primeiro deploy. Resolva assim:

1. Faça o deploy dos dois projetos com as variáveis que já sabe.
2. Anote os domínios que a Vercel atribuiu (ou aponte domínios próprios agora, se for o caso).
3. Preencha as três URLs.
4. **Redeploy nos dois projetos** — variável de ambiente nova só vale em build novo.

---

## Passo 5 — Aplicar o schema no Supabase

Rode da sua máquina, apontando para a **`DIRECT_URL`** (porta 5432, sem pooler):

```bash
cd apps/api

# Windows PowerShell
$env:DATABASE_URL="postgresql://postgres.<ref>:<SENHA>@...:5432/postgres"
$env:DIRECT_URL=$env:DATABASE_URL
npx prisma migrate deploy

# macOS / Linux
DATABASE_URL="postgresql://postgres.<ref>:<SENHA>@...:5432/postgres" \
DIRECT_URL="postgresql://postgres.<ref>:<SENHA>@...:5432/postgres" \
npx prisma migrate deploy
```

Repita esse comando a cada deploy que traga uma migration nova. Ele é seguro de rodar quando não há
nada pendente — nesse caso, não faz nada.

> **Não coloque `migrate deploy` no build da Vercel.** Builds rodam em paralelo (produção e preview),
> e migration concorrente é a receita para um schema meio aplicado. Deploy de schema é passo
> deliberado.

### Criar o primeiro usuário

O login é criado pelo seed. Em produção você quase certamente **não** quer os 520 pedidos de
demonstração — mas se este for um ambiente de demonstração, ou se você quiser popular tudo:

```bash
cd apps/api
DATABASE_URL="<a DIRECT_URL>" \
SEED_ADMIN_EMAIL="dono@lojafolharainha.com.br" \
SEED_ADMIN_PASSWORD="<senha forte>" \
npm run db:seed
```

O seed é idempotente e só toca a loja `demo-folha-rainha`; depois de conectar a Nuvemshop, a loja real
é outra linha e o seed não a alcança. Se quiser apenas o usuário, sem dados de demonstração, rode o
seed num banco descartável e crie o usuário em produção pelo Prisma Studio (`npm run db:studio` com a
`DIRECT_URL`) — lembrando que a senha é um hash bcrypt.

---

## Passo 6 — Registrar a URL de produção no Partner Portal

No Partner Portal da Nuvemshop, na configuração do app, cadastre a redirect URI:

```
https://folha-rainha-api.vercel.app/api/integrations/nuvemshop/callback
```

Trocando pelo domínio real da sua API. Ela precisa bater **exatamente** com `API_PUBLIC_URL` — é
`API_PUBLIC_URL` que a aplicação usa para montar essa mesma URL e a de webhook
(`{API_PUBLIC_URL}/api/webhooks/nuvemshop`, registrada automaticamente ao conectar).

Se você usar domínio próprio, atualize os dois lugares: `API_PUBLIC_URL` na Vercel **e** a redirect URI
no portal.

> **Atenção à proteção de deploy da Vercel.** Se "Deployment Protection" estiver ativa no projeto da
> API, a callback do OAuth e os webhooks recebem uma tela de login em vez da rota. Deixe a produção da
> API pública — as rotas sensíveis já são protegidas pelo guard de autenticação do próprio Nest, e as
> quatro públicas são, por natureza, públicas: `/health`, o login, a callback do OAuth (protegida por
> um `state` de uso único) e o webhook (protegido por HMAC).

---

## Passo 7 — Verificar

```bash
# 1. A API está de pé e enxerga o banco
curl https://folha-rainha-api.vercel.app/health
# → {"status":"ok","database":"up","uptime":…,"timestamp":"…"}

# 2. Login funciona
curl -X POST https://folha-rainha-api.vercel.app/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"dono@lojafolharainha.com.br","password":"<senha>"}'
```

Depois, no navegador: abra o dashboard, faça login, vá em **Configurações › Integrações** e conecte a
Nuvemshop. A primeira sincronização começa sozinha ao voltar da autorização; acompanhe na tabela de
execuções, na mesma tela.

Se o login "funciona mas não entra" (volta para `/login`), o problema é quase sempre cookie
cross-domain: confira que os dois lados estão em `https`, que `WEB_APP_URL` no projeto da API é
exatamente a origem do dashboard, e que você não sobrescreveu `NODE_ENV`.

---

## Os limites do plano gratuito

Vale saber antes de prometer algo ao cliente:

- **Cold start.** Uma função sem tráfego recente precisa bootar o Nest inteiro na primeira
  requisição — na prática, 2 a 5 segundos. O `vercel.ts` já minimiza o estrago (a aplicação é
  construída uma vez por instância quente e requisições frias simultâneas compartilham a mesma
  promessa), mas o primeiro acesso da manhã será lento. Não há como eliminar isso no plano gratuito.
- **Duração da função.** `maxDuration: 60` no `vercel.json`. Uma sincronização inicial de catálogo
  grande, com o espaçamento de 500 ms entre chamadas que a plataforma exige, pode passar disso e ser
  cortada no meio. O sync é feito para sobreviver a isso — a execução vira `PARTIAL`, o marcador
  `lastSyncedAt` **não** avança, e a próxima sincronização retoma. Mas em catálogo grande você vai
  precisar de mais de uma rodada.
- **Sincronização em segundo plano é frágil por natureza.** O trabalho iniciado depois da resposta
  não tem garantia de execução em ambiente serverless. Os webhooks contornam isso processando inline;
  a sincronização completa é que fica sujeita ao corte acima.
- **Conexões do Postgres.** É por isso que `connection_limit=1` não é opcional. Sem ele, uma
  rajada de instâncias frias esgota o limite do projeto Supabase.
- **Supabase gratuito pausa projetos ociosos** após alguns dias sem atividade. O primeiro acesso
  depois disso falha até o projeto acordar.
- **Sem cron.** Não há sincronização agendada nesta versão (veja
  [ARCHITECTURE.md](ARCHITECTURE.md#7-simplificações-deliberadas)). O dado chega por webhook ou por
  sincronização manual.

---

## A rota de fuga: contêiner numa VPS

`apps/api/Dockerfile` roda **o mesmo backend, sem uma linha alterada**. É para onde o produto está
indo: single-tenant, processo sempre de pé, sem cold start, sem teto de 60 segundos e com espaço para
uma fila de jobs de verdade.

Duas coisas antes do primeiro build:

- **As migrations precisam existir** (Passo 0). O contêiner roda `prisma migrate deploy` antes de
  subir o servidor; sem `apps/api/prisma/migrations/`, ele falha no start — de propósito, alto e claro.
- **O `.dockerignore` mora no contexto.** O build usa a raiz do repositório como contexto, e o Docker
  lê o `.dockerignore` de lá. `apps/api/.dockerignore` é a cópia canônica destas regras; copie-a para
  `apps/api/Dockerfile.dockerignore` (BuildKit lê esse nome primeiro) ou para a raiz. Sem isso o build
  continua correto — o Dockerfile copia caminhos explícitos, nunca o contexto inteiro — só fica lento,
  porque o daemon recebe todos os `node_modules/` junto.

```bash
# Build a partir da RAIZ do repositório (o Dockerfile precisa do package-lock.json da raiz)
docker build -f apps/api/Dockerfile -t folha-rainha-api .

docker run -d --name folha-api -p 3333:3333 \
  -e DATABASE_URL="postgresql://usuario:senha@host:5432/folha_rainha" \
  -e DIRECT_URL="postgresql://usuario:senha@host:5432/folha_rainha" \
  -e JWT_SECRET="..." \
  -e ENCRYPTION_KEY="..." \
  -e WEB_APP_URL="https://painel.seudominio.com.br" \
  -e API_PUBLIC_URL="https://api.seudominio.com.br" \
  -e NUVEMSHOP_CLIENT_ID="..." \
  -e NUVEMSHOP_CLIENT_SECRET="..." \
  -e NUVEMSHOP_APP_CONTACT="suporte@seudominio.com.br" \
  folha-rainha-api
```

O contêiner roda `prisma migrate deploy` no start, antes de subir o servidor: o schema fica em dia
sozinho a cada restart, e o advisory lock do Prisma garante que subir várias réplicas ao mesmo tempo
não aplique a mesma migration duas vezes. **Defina `DIRECT_URL` também** — é ela que o
`migrate deploy` usa (`directUrl` no `schema.prisma`). Com Postgres próprio, sem pooler na frente, as
duas strings podem ser idênticas.

O que muda em relação à Vercel:

- Coloque um reverse proxy na frente (Caddy ou nginx) para TLS. A aplicação escuta HTTP puro em
  `0.0.0.0:$PORT`.
- Atualize `API_PUBLIC_URL` **e** a redirect URI no Partner Portal para o novo domínio.
- Health check: `GET /health` (fora do prefixo `/api`) — é o que o Docker `HEALTHCHECK` do próprio
  Dockerfile já consulta.
- O dashboard pode continuar na Vercel apontando `API_URL` para o novo domínio, ou ir para o mesmo
  servidor. As duas combinações funcionam; o cookie cross-domain já está resolvido.

# Por que gru1

As funcoes rodam em `gru1` (Sao Paulo) porque o banco fica no Supabase
`sa-east-1`. No padrao `iad1` (Washington) cada ida e volta ao banco cruzava
~9000 km: um `SELECT 1` no `/health` custava 1.2-2.9s e o `/analytics/overview`,
que faz dezenas de round trips, levava 8.3s. Mantenha as funcoes na mesma
regiao do banco.
