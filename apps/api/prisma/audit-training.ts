/**
 * A loja de treino parece uma loja de verdade?
 *
 * Somente leitura. Mede o que um dono olharia e diria "isso não é a minha
 * realidade": meses de estoque na prateleira, quanto do faturamento vira lucro,
 * se a margem tem alguma variação, e se cada mês que vende também custa.
 *
 * Existe como script, e não como teste, porque o dado que ele julga é gerado por
 * um seed e mora num banco — um assert em CI não teria o que ler.
 *
 *   npx tsx prisma/audit-training.ts
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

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

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { PrismaClient } = require('@prisma/client') as typeof import('@prisma/client');

const prisma = new PrismaClient();
const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

function line(label: string, value: string, verdict?: boolean): void {
  const mark = verdict === undefined ? ' ' : verdict ? '✓' : '✗';
  console.log(`  ${mark} ${label.padEnd(38, ' ')} ${value}`);
}

async function main(): Promise<void> {
  const store = await prisma.store.findFirst({
    where: { isDemo: true },
    select: { id: true, name: true, monthlyRevenueGoal: true, ownerMonthlySalary: true },
  });
  if (!store) throw new Error('Loja de treino não encontrada.');

  console.log('');
  console.log(`  Auditoria da loja de treino — ${store.name}`);
  console.log(`  ${'-'.repeat(62)}`);

  // --- Estoque -------------------------------------------------------------
  const variants = await prisma.productVariant.findMany({
    where: { product: { storeId: store.id } },
    select: { stock: true, price: true, costPrice: true },
  });

  const units = variants.reduce((sum, v) => sum + (v.stock ?? 0), 0);
  const atCost = variants.reduce(
    (sum, v) => sum + (v.stock ?? 0) * Number(v.costPrice ?? 0),
    0,
  );

  const sold30 = await prisma.$queryRaw<{ units: bigint | null }[]>`
    SELECT sum(oi."quantity")::bigint AS units
    FROM "order_items" oi
    JOIN "orders" o ON o."id" = oi."orderId"
    WHERE o."storeId" = ${store.id}
      AND o."status" <> 'CANCELLED'
      AND o."paymentStatus" IN ('PAID','AUTHORIZED','PARTIALLY_PAID','PARTIALLY_REFUNDED')
      AND o."placedAt" >= now() - interval '30 days'
  `;
  const monthlyUnits = Number(sold30[0]?.units ?? 0);
  const cover = monthlyUnits > 0 ? units / monthlyUnits : Infinity;

  const zeroed = variants.filter((v) => (v.stock ?? 0) === 0).length;
  const low = variants.filter((v) => (v.stock ?? 0) > 0 && (v.stock ?? 0) <= 5).length;
  const healthy = variants.length - zeroed - low;

  line('Unidades em estoque', `${units}`);
  line('Valor a custo', brl.format(atCost));
  line('Unidades vendidas em 30 dias', `${monthlyUnits}`);
  line(
    'Meses de estoque na prateleira',
    // Três a cinco meses é o que 326 SKUs de vestuário custam: ter todos os
    // tamanhos na prateleira é o que empurra a cobertura agregada para cima, e
    // não exagero de compra.
    `${cover.toFixed(1)} (alvo 2,0 a 6,0)`,
    cover >= 2 && cover <= 6,
  );

  // A forma dos baldes, e não só a cobertura.
  //
  // Cobertura em meses é um número agregado e esconde como as unidades estão
  // distribuídas: 620 peças em 326 variações davam 1,2 mês de cobertura — dentro
  // de qualquer alvo razoável — e ao mesmo tempo 90 variações zeradas com 225 em
  // estoque baixo. O dono não vê a cobertura; ele vê que a tela diz que a loja
  // inteira está acabando.
  const healthyShare = healthy / variants.length;
  line(
    'Variações em ordem',
    `${healthy} de ${variants.length} (${(healthyShare * 100).toFixed(0)}%, alvo ≥ 62%)`,
    healthyShare >= 0.62,
  );
  line(
    'Faltas visíveis mas não dominantes',
    `${zeroed} zeradas, ${low} baixas (alvo: ambas ≥ 1 e juntas ≤ 38%)`,
    zeroed >= 1 && low >= 1 && (zeroed + low) / variants.length <= 0.38,
  );

  // --- Margem --------------------------------------------------------------
  const ratios = variants
    .filter((v) => v.costPrice !== null && Number(v.price) > 0)
    .map((v) => (1 - Number(v.costPrice) / Number(v.price)) * 100)
    .sort((a, b) => a - b);

  const spread = (ratios.at(-1) ?? 0) - (ratios[0] ?? 0);
  line(
    'Margem na etiqueta',
    `${ratios[0]?.toFixed(1)}% a ${ratios.at(-1)?.toFixed(1)}% (espalhamento ${spread.toFixed(0)} p.p., alvo ≥ 30)`,
    spread >= 30,
  );
  line(
    'Peças abaixo de 35% de margem',
    `${ratios.filter((r) => r < 35).length} (alvo ≥ 1)`,
    ratios.filter((r) => r < 35).length >= 1,
  );

  // --- Custo igual entre tamanhos do mesmo produto -------------------------
  const spreadWithin = await prisma.$queryRaw<{ produtos: bigint }[]>`
    SELECT count(*)::bigint AS produtos FROM (
      SELECT v."productId"
      FROM "product_variants" v
      JOIN "products" p ON p."id" = v."productId"
      WHERE p."storeId" = ${store.id}
      GROUP BY v."productId"
      HAVING count(DISTINCT v."price") = 1 AND count(DISTINCT v."costPrice") > 1
    ) t
  `;
  line(
    'Produtos com custo diferente no mesmo preço',
    `${spreadWithin[0]?.produtos ?? 0} (alvo 0)`,
    Number(spreadWithin[0]?.produtos ?? 0) === 0,
  );

  // --- Meses que vendem e não custam --------------------------------------
  const months = await prisma.$queryRaw<{ mes: string; pedidos: number; receita: string }[]>`
    SELECT to_char("placedAt" AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM') AS mes,
           count(*)::int AS pedidos,
           round(sum("total")::numeric, 2)::text AS receita
    FROM "orders"
    WHERE "storeId" = ${store.id}
      AND "status" <> 'CANCELLED'
      AND "paymentStatus" IN ('PAID','AUTHORIZED','PARTIALLY_PAID','PARTIALLY_REFUNDED')
    GROUP BY 1 ORDER BY 1
  `;

  const expenseMonths = await prisma.$queryRaw<{ mes: string }[]>`
    SELECT DISTINCT to_char("competenceMonth", 'YYYY-MM') AS mes
    FROM "expenses"
    WHERE "storeId" = ${store.id} AND "competenceMonth" IS NOT NULL
  `;
  const withExpenses = new Set(expenseMonths.map((row) => row.mes));
  const bare = months.filter((row) => !withExpenses.has(row.mes));

  line(
    'Meses que vendem sem nenhum gasto',
    `${bare.length}${bare.length ? ` (${bare.map((b) => b.mes).join(', ')})` : ''} (alvo 0)`,
    bare.length === 0,
  );

  // --- Canal ---------------------------------------------------------------
  const byChannel = await prisma.order.groupBy({
    by: ['channel'],
    where: { storeId: store.id },
    _count: { _all: true },
  });
  const withChannel = byChannel
    .filter((row) => row.channel !== null)
    .reduce((sum, row) => sum + row._count._all, 0);
  const total = byChannel.reduce((sum, row) => sum + row._count._all, 0);
  line(
    'Pedidos com canal registrado',
    `${withChannel} de ${total} (alvo ≥ 15%)`,
    total > 0 && withChannel / total >= 0.15,
  );

  // --- Capital -------------------------------------------------------------
  const capital = await prisma.capitalMovement.groupBy({
    by: ['direction'],
    where: { storeId: store.id },
    _sum: { amount: true },
  });
  const put = Number(
    capital.find((row) => row.direction === 'CONTRIBUTION')?._sum.amount ?? 0,
  );
  line(
    'Aporte cobre o estoque',
    // Metade, e não o total: sete meses de operação também financiaram parte da
    // prateleira, e exigir cobertura integral do aporte seria pedir que a loja
    // nunca tivesse reinvestido nada.
    `${brl.format(put)} contra ${brl.format(atCost)}`,
    put >= atCost * 0.5,
  );

  console.log(`  ${'-'.repeat(62)}`);
  console.log('  Faturamento por mês');
  for (const row of months) {
    console.log(
      `    ${row.mes}  ${String(row.pedidos).padStart(3)} pedidos  ${brl.format(Number(row.receita))}`,
    );
  }
  console.log('');
}

main()
  .then(() => prisma.$disconnect())
  .catch(async (error: unknown) => {
    console.error('Auditoria falhou:', error);
    await prisma.$disconnect();
    process.exit(1);
  });
