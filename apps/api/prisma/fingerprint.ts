/**
 * A prova de que a loja real não foi tocada.
 *
 * Somente leitura, e de propósito escrito como script separado: toda vez que
 * algo é rodado contra o banco de produção — um seed de treino, um teste de
 * ponta a ponta, uma migração — a pergunta que importa é uma só, e ela precisa
 * de resposta ANTES e DEPOIS, não de uma promessa.
 *
 * O digest cobre exatamente o que dói se mudar: preço, custo, estoque e SKU de
 * cada variação, o catálogo, os pedidos, e a conexão com a plataforma. Duas
 * execuções com o mesmo digest são a evidência de que nada mudou; digests
 * diferentes dizem QUAL bloco mudou, porque cada um é hasheado à parte.
 *
 *   npx tsx prisma/fingerprint.ts            # todas as lojas
 *   npx tsx prisma/fingerprint.ts --real     # só as que não são de treino
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Carrega .env sem depender de nenhum runner, e com `.env.production` na frente.
 *
 * O `DATABASE_URL` que já veio do shell sempre ganha — é assim que se aponta
 * este script para produção sem editar arquivo nenhum.
 */
function loadDotEnvFiles(): void {
  for (const name of ['.env.production', '.env.local', '.env']) {
    const path = join(process.cwd(), name);
    if (!existsSync(path)) continue;

    for (const rawLine of readFileSync(path, 'utf8').split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;

      const equals = line.indexOf('=');
      if (equals === -1) continue;

      const key = line.slice(0, equals).trim();
      if (process.env[key] !== undefined) continue;

      let value = line.slice(equals + 1).trim();
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }
      process.env[key] = value;
    }
  }
}

loadDotEnvFiles();

// `require` aqui, e não um import no topo, por um motivo que custou um
// diagnóstico errado: o Prisma Client carrega o `.env` do schema no momento em
// que é importado, e todo import é avaliado antes do corpo do módulo. Com
// import no topo, o `.env` local (localhost) chegava primeiro, o loader acima
// encontrava a variável já preenchida, respeitava — e o script apontava para um
// banco que não era o pedido, sem dizer nada.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { PrismaClient } = require('@prisma/client') as typeof import('@prisma/client');

const prisma = new PrismaClient();

const REAL_ONLY = process.argv.includes('--real');

function digest(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 16);
}

async function fingerprintStore(store: {
  id: string;
  name: string;
  isDemo: boolean;
  externalId: string;
}): Promise<void> {
  const [products, variants, orders, connection, revenue] = await Promise.all([
    prisma.product.findMany({
      where: { storeId: store.id },
      select: { externalId: true, name: true, status: true },
      orderBy: { externalId: 'asc' },
    }),
    prisma.productVariant.findMany({
      where: { product: { storeId: store.id } },
      select: {
        externalId: true,
        sku: true,
        price: true,
        compareAtPrice: true,
        costPrice: true,
        stock: true,
        stockManaged: true,
      },
      orderBy: { externalId: 'asc' },
    }),
    prisma.order.findMany({
      where: { storeId: store.id },
      select: { externalId: true, total: true, status: true, paymentStatus: true },
      orderBy: { externalId: 'asc' },
    }),
    prisma.storeConnection.findFirst({
      where: { storeId: store.id },
      select: {
        status: true,
        platform: true,
        externalUserId: true,
        scope: true,
        accessTokenCipher: true,
      },
    }),
    prisma.order.aggregate({ where: { storeId: store.id }, _sum: { total: true } }),
  ]);

  const platformWrites = await prisma.$queryRaw<{ count: bigint }[]>`
    SELECT count(*)::bigint AS count FROM "platform_writes" WHERE "storeId" = ${store.id}
  `.catch(() => [{ count: 0n }]);

  console.log('');
  console.log(`  ${store.name}  ${store.isDemo ? '[TREINO]' : '[REAL]'}`);
  console.log(`  ${'-'.repeat(64)}`);
  line('externalId', store.externalId);
  line('produtos', String(products.length));
  line('variações', String(variants.length));
  line('pedidos', String(orders.length));
  line('soma dos pedidos', String(revenue._sum.total ?? 0));
  line('escritas na plataforma', String(platformWrites[0]?.count ?? 0));
  console.log(`  ${'-'.repeat(64)}`);
  // O que mais dói se mudar sozinho: preço, custo, estoque e SKU.
  line('digest PREÇOS/CUSTOS', digest(variants.map((v) => [v.externalId, String(v.price), String(v.compareAtPrice), String(v.costPrice), v.stock, v.stockManaged, v.sku])));
  line('digest CATÁLOGO', digest(products.map((p) => [p.externalId, p.name, p.status])));
  line('digest PEDIDOS', digest(orders.map((o) => [o.externalId, String(o.total), o.status, o.paymentStatus])));
  line(
    'digest CONEXÃO',
    connection
      ? digest([
          connection.status,
          connection.platform,
          connection.externalUserId,
          connection.scope,
          // O token entra hasheado: mudou ou não mudou é o que importa, e o
          // valor nunca deve aparecer num log.
          createHash('sha256').update(connection.accessTokenCipher ?? '').digest('hex'),
        ])
      : 'sem conexão',
  );
}

function line(label: string, value: string): void {
  console.log(`  ${label.padEnd(24, ' ')} ${value}`);
}

async function main(): Promise<void> {
  const stores = await prisma.store.findMany({
    where: REAL_ONLY ? { isDemo: false } : {},
    select: { id: true, name: true, isDemo: true, externalId: true },
    orderBy: { createdAt: 'asc' },
  });

  console.log('');
  console.log(`  Impressão digital do banco — ${new Date().toISOString()}`);

  for (const store of stores) await fingerprintStore(store);

  console.log('');
}

main()
  .then(() => prisma.$disconnect())
  .catch(async (error: unknown) => {
    console.error('Fingerprint failed:', error);
    await prisma.$disconnect();
    process.exit(1);
  });
