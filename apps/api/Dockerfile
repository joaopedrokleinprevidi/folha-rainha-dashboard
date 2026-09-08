# syntax=docker/dockerfile:1

# ---------------------------------------------------------------------------
# Folha Rainha — API (NestJS 11 + Prisma 6)
#
# O CONTEXTO DO BUILD É A RAIZ DO REPOSITÓRIO, não esta pasta: isto é um
# monorepo npm workspaces e o package-lock.json vive lá em cima.
#
#   docker build -f apps/api/Dockerfile -t folha-rainha-api .
#
# Nenhum COPY traz o contexto inteiro — todos os caminhos são explícitos. O
# build é correto mesmo sem .dockerignore; o .dockerignore só o deixa rápido.
#
# O contêiner roda `prisma migrate deploy` antes de subir o servidor, então
# apps/api/prisma/migrations/ precisa existir e estar commitada
# (veja docs/DEPLOY.md, Passo 0).
# ---------------------------------------------------------------------------

ARG NODE_IMAGE=node:22-alpine

# ---------------------------------------------------------------------------
# 1. deps — dependências completas (dev incluídas) do workspace @folha/api
# ---------------------------------------------------------------------------
FROM ${NODE_IMAGE} AS deps
WORKDIR /app

# O engine de query do Prisma linka contra OpenSSL 3 no Alpine.
RUN apk add --no-cache openssl

ENV npm_config_fund=false \
    npm_config_audit=false \
    npm_config_update_notifier=false

# Só os manifestos primeiro: a camada de instalação só é reconstruída quando
# uma dependência muda, não a cada alteração de código.
# O package.json do @folha/web também entra porque `npm ci` valida o lockfile
# contra TODOS os workspaces declarados — mesmo os que não vamos instalar.
COPY package.json package-lock.json .npmrc ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json

# Instala apenas o workspace da API (mais a raiz). Tirar `--workspace` daqui
# instalaria também o dashboard, que este contêiner não serve.
RUN npm ci --include-workspace-root --workspace @folha/api

# ---------------------------------------------------------------------------
# 2. builder — prisma generate + nest build
# ---------------------------------------------------------------------------
FROM ${NODE_IMAGE} AS builder
WORKDIR /app

RUN apk add --no-cache openssl

COPY --from=deps /app/node_modules ./node_modules
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/nest-cli.json apps/api/tsconfig.json apps/api/
COPY apps/api/prisma ./apps/api/prisma
COPY apps/api/src ./apps/api/src

# `npm run build -w @folha/api` é, literalmente, `prisma generate && nest build`.
#
# A compilação TEM de passar pelo tsc: o Nest depende dos metadados
# `design:paramtypes` para resolver a injeção de dependência, e nenhum bundler
# baseado em esbuild os emite. O resultado sai em apps/api/dist/main.js, e o
# cliente do Prisma, em node_modules/.prisma/client (hoisted pelo workspace).
RUN npm run build --workspace @folha/api

# ---------------------------------------------------------------------------
# 3. prod-deps — árvore de dependências sem as de desenvolvimento
# ---------------------------------------------------------------------------
FROM ${NODE_IMAGE} AS prod-deps
WORKDIR /app

RUN apk add --no-cache openssl

ENV npm_config_fund=false \
    npm_config_audit=false \
    npm_config_update_notifier=false

COPY package.json package-lock.json .npmrc ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json

RUN npm ci --omit=dev --include-workspace-root --workspace @folha/api \
    && npm cache clean --force

# ---------------------------------------------------------------------------
# 4. runner — a imagem final
# ---------------------------------------------------------------------------
FROM ${NODE_IMAGE} AS runner

# tini vira o PID 1: recolhe processos zumbis e repassa SIGTERM, para que
# `docker stop` encerre o Nest de verdade em vez de matá-lo no timeout.
RUN apk add --no-cache openssl tini \
    && addgroup -S folha \
    && adduser -S -G folha -h /app folha

WORKDIR /app/apps/api

# CHECKPOINT_DISABLE desliga a checagem de versão do Prisma, que tentaria
# escrever cache no home do usuário e falar com a rede a cada start.
ENV NODE_ENV=production \
    PORT=3333 \
    PATH="/app/node_modules/.bin:${PATH}" \
    CHECKPOINT_DISABLE=1

# Dependências de produção.
COPY --from=prod-deps --chown=folha:folha /app/node_modules /app/node_modules

# O CLI do Prisma é devDependency, mas o start precisa dele para aplicar as
# migrations. Ele vem do builder, e não de uma instalação nova: mesma resolução,
# mesmo lockfile, mesmos engines já baixados. `.prisma` é o cliente gerado.
COPY --from=builder --chown=folha:folha /app/node_modules/prisma /app/node_modules/prisma
COPY --from=builder --chown=folha:folha /app/node_modules/@prisma /app/node_modules/@prisma
COPY --from=builder --chown=folha:folha /app/node_modules/.prisma /app/node_modules/.prisma

# Recria o atalho que o `bin` do pacote prisma declara (build/index.js), perdido
# ao copiar pacotes avulsos entre estágios.
RUN mkdir -p /app/node_modules/.bin \
    && ln -sf ../prisma/build/index.js /app/node_modules/.bin/prisma \
    && chown -h folha:folha /app/node_modules/.bin/prisma \
    && chown folha:folha /app /app/apps /app/apps/api

# A aplicação compilada, o manifesto (para `npm run` e para a resolução de
# módulos) e o schema + migrations que o `migrate deploy` consome.
COPY --from=builder --chown=folha:folha /app/apps/api/dist ./dist
COPY --chown=folha:folha apps/api/package.json ./package.json
COPY --chown=folha:folha apps/api/prisma ./prisma

USER folha

EXPOSE 3333

# /health fica FORA do prefixo /api (veja main.ts) e toca o banco.
HEALTHCHECK --interval=30s --timeout=5s --start-period=25s --retries=3 \
    CMD wget -q --spider "http://127.0.0.1:${PORT}/health" || exit 1

ENTRYPOINT ["/sbin/tini", "--"]

# Migrations antes do servidor: o schema fica em dia a cada restart. O
# `migrate deploy` do Prisma toma um advisory lock, então subir várias réplicas
# ao mesmo tempo é seguro — só uma aplica. `exec` entrega o PID ao node, para
# que ele receba os sinais em vez do shell.
CMD ["sh", "-c", "prisma migrate deploy && exec node dist/main.js"]
