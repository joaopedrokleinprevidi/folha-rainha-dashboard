/**
 * Demo seed for Loja Folha Rainha.
 *
 * This script builds a *believable* store, not random noise: the order volume
 * follows a growth trend, a weekly rhythm and two promo spikes, and every money
 * figure is computed in integer cents so subtotal - discount + shipping always
 * equals the total.
 *
 * It is deterministic on purpose. No `Math.random()` is used anywhere; every
 * decision comes out of mulberry32 streams with fixed seeds, so the same store
 * comes out of every run and screenshots stay reproducible.
 *
 * It is also idempotent and narrow: it only ever writes to the store whose
 * externalId is `demo-folha-rainha`, wiping that store's generated rows before
 * regenerating them. A real connected store is never touched.
 *
 *   npm run db:seed        (from the repo root or apps/api)
 */

import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Prisma, PrismaClient } from '@prisma/client';
import { hash } from 'bcryptjs';
import {
  FulfillmentStatus,
  OrderStatus,
  PaymentStatus,
} from '../src/domain/ecommerce/entities';
import { isRevenueOrder } from '../src/domain/ecommerce/metrics';
import { computeCommission } from '../src/domain/pricing/profit';
import realCatalog from './catalog.json';

// ---------------------------------------------------------------------------
// Environment
// ---------------------------------------------------------------------------

/**
 * Minimal .env reader. `tsx prisma/seed.ts` does not go through the Nest boot
 * sequence, so DATABASE_URL and the SEED_* values are loaded here without
 * pulling a dependency in. Existing process env always wins.
 */
function loadDotEnvFiles(): void {
  const candidates = [
    resolve(__dirname, '..', '.env'),
    resolve(__dirname, '..', '..', '..', '.env'),
  ];

  for (const file of candidates) {
    if (!existsSync(file)) continue;

    for (const rawLine of readFileSync(file, 'utf8').split(/\r?\n/)) {
      const match = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(rawLine);
      if (!match) continue;

      const key = match[1];
      if (process.env[key] !== undefined) continue;

      let value = match[2];
      const quoted =
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"));
      if (quoted && value.length >= 2) value = value.slice(1, -1);

      process.env[key] = value;
    }
  }
}

loadDotEnvFiles();

const prisma = new PrismaClient();

const ADMIN_EMAIL = (process.env.SEED_ADMIN_EMAIL ?? 'admin@lojafolharainha.com.br')
  .toLowerCase()
  .trim();
/**
 * Deliberately not defaulted in production: a hard-coded admin password in a
 * public repo is a working login for anyone who read the source. Local runs
 * keep a convenience default so `npm run db:seed` just works.
 */
const ADMIN_PASSWORD = (() => {
  const fromEnv = process.env.SEED_ADMIN_PASSWORD;
  if (fromEnv && fromEnv.length >= 8) return fromEnv;
  if (process.env.NODE_ENV === 'production') {
    throw new Error(
      'SEED_ADMIN_PASSWORD é obrigatória em produção (mínimo 8 caracteres). ' +
        'Defina-a antes de rodar o seed.',
    );
  }
  return 'folharainha2026';
})();
const ADMIN_NAME = process.env.SEED_ADMIN_NAME ?? 'Administrador';

// ---------------------------------------------------------------------------
// Deterministic randomness
// ---------------------------------------------------------------------------

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** "FOLH" / "ORDE" / "LIFE" — changing these reshuffles the demo store. */
const CATALOG_SEED = 0x464f4c48;
const ORDERS_SEED = 0x4f524445;
const LIFECYCLE_SEED = 0x4c494645;

/**
 * The active stream. Order generation runs several times while the growth curve
 * is calibrated, so it restarts from ORDERS_SEED on every attempt and produces
 * byte-identical data for a given curve.
 */
let rand = mulberry32(CATALOG_SEED);

function resetStream(seed: number): void {
  rand = mulberry32(seed);
}

const randInt = (min: number, max: number): number => min + Math.floor(rand() * (max - min + 1));
const chance = (probability: number): boolean => rand() < probability;

function pick<T>(items: readonly T[]): T {
  return items[Math.floor(rand() * items.length)];
}

type WeightedEntries<T> = readonly (readonly [T, number])[];

function weightedPick<T>(entries: WeightedEntries<T>): T {
  let total = 0;
  for (const [, weight] of entries) total += weight;

  let cursor = rand() * total;
  for (const [value, weight] of entries) {
    cursor -= weight;
    if (cursor <= 0) return value;
  }
  return entries[entries.length - 1][0];
}

function shuffle<T>(items: readonly T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    const swap = copy[i];
    copy[i] = copy[j];
    copy[j] = swap;
  }
  return copy;
}

// ---------------------------------------------------------------------------
// Money + time helpers
// ---------------------------------------------------------------------------

/** Every amount travels as integer cents and only becomes Decimal at write time. */
const toCents = (reais: number): number => Math.round(reais * 100);
const decimal = (cents: number): string => (cents / 100).toFixed(2);
const kilos = (value: number): string => value.toFixed(3);

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

const NOW = new Date();
const WINDOW_DAYS = 180;

/** Local midnight of the oldest day in the window, DST-safe. */
const FIRST_DAY = new Date(NOW.getFullYear(), NOW.getMonth(), NOW.getDate() - (WINDOW_DAYS - 1));

const dayDate = (index: number): Date =>
  new Date(FIRST_DAY.getFullYear(), FIRST_DAY.getMonth(), FIRST_DAY.getDate() + index);

const addHours = (date: Date, hours: number): Date => new Date(date.getTime() + hours * HOUR_MS);
const addDays = (date: Date, days: number): Date => new Date(date.getTime() + days * DAY_MS);
const daysAgo = (days: number): Date => new Date(NOW.getTime() - days * DAY_MS);
const earliest = (a: Date, b: Date): Date => (a.getTime() <= b.getTime() ? a : b);
const latest = (dates: readonly Date[]): Date =>
  dates.reduce((acc, date) => (date.getTime() > acc.getTime() ? date : acc));

const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

function slug(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

// ---------------------------------------------------------------------------
// Demo store identity
// ---------------------------------------------------------------------------

const DEMO_EXTERNAL_ID = 'demo-folha-rainha';
const STORE_NAME = 'Loja Folha Rainha';
const STORE_DOMAIN = 'lojafolharainha.com.br';
const LOW_STOCK_THRESHOLD = 5;

const CUSTOMER_COUNT = 190;
/**
 * Calibrado para o porte que o painel precisa demonstrar: uma loja que fatura
 * por volta de R$ 40 mil no mês, que é a meta cadastrada na loja de treino.
 *
 * Com 520 pedidos o mês mais recente fechava em R$ 28 mil, e a tela de meta
 * mostrava uma loja sempre correndo atrás — o que ensina o recurso errado.
 */
const ORDER_COUNT = 760;
/** Checkouts finished without an account. Keeps the customer link nullable in the demo. */
const GUEST_ORDER_RATE = 0.08;
/** Last 30 days vs. the 30 before. */
const TARGET_MONTHLY_GROWTH = 1.35;

// ---------------------------------------------------------------------------
// Catalog
// ---------------------------------------------------------------------------

type Category =
  | 'Camisetas Coloridas'
  | 'Camisetas Brancas'
  | 'Linha Santo Daime'
  | 'Povo da Rua'
  | 'Oversize'
  | 'Canecas'
  | 'Garrafas Squeeze'
  | 'Porta Guias';

interface CatalogEntry {
  name: string;
  category: Category;
  skuBase: string;
  /** Price in reais for the base sizes; GG may carry a small surcharge. */
  price: number;
  color: string | null;
  status: 'ACTIVE' | 'DRAFT' | 'ARCHIVED';
  /** Relative demand. 0 keeps a product out of the order stream. */
  popularity: number;
  tagline: string;
  tags: string[];
  /** Real photograph of the product, served from the web app's /public. */
  imageUrl: string;
  images: string[];
}

const APPAREL_CATEGORIES: readonly Category[] = [
  'Camisetas Coloridas',
  'Camisetas Brancas',
  'Linha Santo Daime',
  'Povo da Rua',
  'Oversize',
];

const SIZES = ['P', 'M', 'G', 'GG'] as const;

/**
 * Que fatia do preço é custo, por categoria.
 *
 * Antes era `0.38 + rand() * 0.1` para tudo, o que punha as 326 variações entre
 * 52% e 62% de margem bruta — nenhuma peça gorda, nenhuma magra, nenhuma no
 * limite. A tela de "menor margem" existe justamente para achar as magras, e num
 * catálogo assim ela não tem o que achar: ordena 326 números quase iguais.
 *
 * Uma loja de verdade tem a caneca em 70% e a oversize importada em 35%. Os
 * intervalos abaixo são por categoria e largos de propósito.
 */
const COST_RATIO: Record<Category, readonly [number, number]> = {
  Canecas: [0.26, 0.34],
  'Porta Guias': [0.24, 0.32],
  'Garrafas Squeeze': [0.3, 0.38],
  'Camisetas Brancas': [0.4, 0.5],
  'Camisetas Coloridas': [0.44, 0.54],
  'Povo da Rua': [0.44, 0.56],
  'Linha Santo Daime': [0.5, 0.62],
  Oversize: [0.56, 0.68],
};

/**
 * Uma em cada nove peças ativas é uma peça que quase não paga o próprio custo.
 *
 * Não é ruído: é o caso que a tela de precificação existe para encontrar. Sem
 * nenhuma peça no limite, o operador nunca vê a ferramenta funcionar, e a
 * primeira vez que ele vê é com dinheiro de verdade.
 */
const THIN_MARGIN_EVERY = 9;
const THIN_COST_RATIO: readonly [number, number] = [0.7, 0.78];

const CATEGORY_BLURB: Record<Category, string> = {
  'Camisetas Coloridas':
    'Malha 100% algodão penteado 30.1 tingida por reativo, gola ribana e serigrafia com tinta à base de água. Modelagem unissex, do P ao GG.',
  'Camisetas Brancas':
    'Algodão penteado 30.1 branco, gola ribana reforçada e estampa que não craquela na lavagem. Modelagem unissex, do P ao GG.',
  'Linha Santo Daime':
    'Algodão penteado 30.1 com acabamento reforçado na gola e na barra. Pensada para o uso em trabalhos e também no dia a dia.',
  'Povo da Rua':
    'Malha 100% algodão penteado 30.1, estampa em serigrafia de duas cores e etiqueta interna impressa. Modelagem unissex.',
  Oversize:
    'Malha pesada 100% algodão, ombro caído e barra reta. Modelagem oversize unissex — se quiser o caimento justo, peça um tamanho abaixo.',
  Canecas:
    'Cerâmica esmaltada de 325 ml com impressão permanente. Pode ir ao micro-ondas e à lava-louças.',
  'Garrafas Squeeze':
    'Alumínio de 700 ml com pintura fosca, tampa rosqueável e mosquetão. Livre de BPA.',
  'Porta Guias':
    'Algodão cru com forro interno, bordado feito à mão e cordão ajustável. Guarda até seis guias sem embolar.',
};

const CATEGORY_WEIGHT_KG: Record<Category, number> = {
  'Camisetas Coloridas': 0.22,
  'Camisetas Brancas': 0.21,
  'Linha Santo Daime': 0.22,
  'Povo da Rua': 0.22,
  Oversize: 0.29,
  Canecas: 0.42,
  'Garrafas Squeeze': 0.19,
  'Porta Guias': 0.11,
};

/**
 * The demo catalog is the store's REAL catalog.
 *
 * Product names, categories, colourways and photographs were read off the
 * actual product images in assets/catalogo-produtos-imagens and written to
 * prisma/catalog.json. Everything commercial below it — price, SKU, stock,
 * demand weight, description — is generated here, because those numbers live
 * only inside Nuvemshop and we do not have them yet.
 */
interface RealCatalogItem {
  slug: string;
  name: string;
  type: string;
  category: string;
  colorway: string;
  entity: string | null;
  imageUrl: string;
  images: string[];
}

const CATEGORY_FROM_PHOTOS: Record<string, Category> = {
  'Camisetas Coloridas': 'Camisetas Coloridas',
  'Camisetas Brancas': 'Camisetas Brancas',
  'Santo Daime': 'Linha Santo Daime',
  'Povo da Rua': 'Povo da Rua',
  Oversize: 'Oversize',
  Canecas: 'Canecas',
  'Garrafas Squeeze': 'Garrafas Squeeze',
  'Porta Guias': 'Porta Guias',
};

/** Retail price ladders per category, in reais. */
const PRICE_LADDER: Record<Category, readonly number[]> = {
  'Camisetas Coloridas': [89.9, 95, 99.9, 109.9],
  'Camisetas Brancas': [79.9, 85, 89.9, 95],
  'Linha Santo Daime': [89.9, 95, 99.9, 109.9],
  'Povo da Rua': [89.9, 95, 99.9, 109.9],
  Oversize: [109.9, 119.9, 129.9],
  Canecas: [49.9, 55, 59.9],
  'Garrafas Squeeze': [69.9, 79.9, 89.9],
  'Porta Guias': [39.9, 45, 49.9, 59.9],
};

const SKU_PREFIX: Record<string, string> = {
  CAMISETA: 'CAM',
  CANECA: 'CAN',
  GARRAFA: 'GAR',
  PORTA_GUIAS: 'PTG',
  ACESSORIO: 'ACS',
};

/** Words that carry no meaning inside a SKU. */
const SKU_STOPWORDS = new Set([
  'camiseta', 'caneca', 'garrafa', 'squeeze', 'porta', 'guias', 'oversize',
  'de', 'do', 'da', 'das', 'dos', 'e', 'o', 'a', 'as', 'os', 'que', 'com', 'nas', 'no',
]);

function buildSkuBase(item: RealCatalogItem, taken: Set<string>): string {
  const prefix = SKU_PREFIX[item.type] ?? 'FR';
  const words = item.slug
    .split('-')
    .filter((word) => word.length > 1 && !SKU_STOPWORDS.has(word))
    .slice(0, 3)
    .map((word) => word.toUpperCase());

  const base = [prefix, ...(words.length > 0 ? words : ['ITEM'])].join('-');

  // Two different products can reduce to the same words; SKUs must stay unique.
  let candidate = base;
  let suffix = 2;
  while (taken.has(candidate)) {
    candidate = `${base}-${suffix}`;
    suffix += 1;
  }
  taken.add(candidate);
  return candidate;
}

function buildTagline(item: RealCatalogItem, category: Category, index: number): string {
  const colour = item.colorway.toLowerCase();

  if (item.entity) {
    const templates = [
      `${item.entity} em arte desenhada à mão, aplicada na peça ${colour}.`,
      `Homenagem a ${item.entity}, da nossa linha ${category}.`,
      `A força de ${item.entity} estampada em ${colour}, no acabamento da casa.`,
    ];
    return templates[index % templates.length];
  }

  const templates = [
    `Arte exclusiva da Folha Rainha em ${colour}, da linha ${category}.`,
    `Peça ${colour} da linha ${category}, com estampa própria da casa.`,
  ];
  return templates[index % templates.length];
}

const CATALOG: readonly CatalogEntry[] = (() => {
  // A private stream so building the catalog never perturbs the shared one.
  const catalogRand = mulberry32(0xca7a106);
  const takenSkus = new Set<string>();

  return (realCatalog as RealCatalogItem[]).map((item, index) => {
    const category = CATEGORY_FROM_PHOTOS[item.category] ?? 'Camisetas Brancas';
    const ladder = PRICE_LADDER[category];
    const price = ladder[Math.floor(catalogRand() * ladder.length)];

    // A handful of products are parked so the status filters have real data.
    const status: CatalogEntry['status'] =
      index % 23 === 7 ? 'DRAFT' : index % 41 === 13 ? 'ARCHIVED' : 'ACTIVE';

    const tags = [
      'folha rainha',
      category.toLowerCase(),
      ...(item.entity ? [item.entity.toLowerCase()] : []),
      item.colorway.toLowerCase(),
    ];

    return {
      name: item.name,
      category,
      skuBase: buildSkuBase(item, takenSkus),
      price,
      color: item.colorway,
      status,
      // Parked products stay out of the order stream; the rest get a spread of
      // demand so the "top products" ranking is not a flat line.
      popularity: status === 'ACTIVE' ? 2 + Math.floor(catalogRand() * 9) : 0,
      tagline: buildTagline(item, category, index),
      tags: Array.from(new Set(tags)),
      imageUrl: item.imageUrl,
      images: item.images,
    } satisfies CatalogEntry;
  });
})();

// ---------------------------------------------------------------------------
// People
// ---------------------------------------------------------------------------

const FIRST_NAMES: readonly string[] = [
  'Ana', 'Beatriz', 'Camila', 'Carla', 'Daniela', 'Eduarda', 'Fernanda', 'Gabriela',
  'Helena', 'Isabela', 'Juliana', 'Larissa', 'Letícia', 'Luana', 'Mariana', 'Natália',
  'Patrícia', 'Priscila', 'Rafaela', 'Renata', 'Sabrina', 'Tatiane', 'Vanessa', 'Yasmin',
  'Bruna', 'Cristiane', 'Andressa', 'Simone', 'Adriana', 'Michele', 'Aline', 'Débora',
  'André', 'Bruno', 'Caio', 'Daniel', 'Eduardo', 'Felipe', 'Gustavo', 'Henrique',
  'Igor', 'João', 'Lucas', 'Marcelo', 'Matheus', 'Otávio', 'Paulo', 'Rafael',
  'Ricardo', 'Rodrigo', 'Thiago', 'Vinícius', 'Wesley', 'Fábio', 'Leandro', 'Murilo',
  'Sérgio', 'Alexandre', 'Diego', 'Everton',
];

const SURNAMES: readonly string[] = [
  'Silva', 'Santos', 'Oliveira', 'Souza', 'Rodrigues', 'Ferreira', 'Alves', 'Pereira',
  'Lima', 'Gomes', 'Costa', 'Ribeiro', 'Martins', 'Carvalho', 'Almeida', 'Lopes',
  'Soares', 'Fernandes', 'Vieira', 'Barbosa', 'Rocha', 'Dias', 'Nascimento', 'Andrade',
  'Moreira', 'Nunes', 'Marques', 'Machado', 'Mendes', 'Freitas', 'Cardoso', 'Ramos',
  'Gonçalves', 'Santana', 'Teixeira', 'Araújo', 'Correia', 'Cavalcanti', 'Monteiro', 'Batista',
];

const EMAIL_DOMAINS: WeightedEntries<string> = [
  ['gmail.com', 45],
  ['hotmail.com', 20],
  ['outlook.com', 15],
  ['yahoo.com.br', 8],
  ['uol.com.br', 6],
  ['icloud.com', 6],
] as const;

interface Location {
  city: string;
  state: string;
  ddd: string;
  /** First digit of the CEP, so the generated codes land in the right region. */
  zipHead: string;
  weight: number;
}

const LOCATIONS: readonly Location[] = [
  { city: 'São Paulo', state: 'SP', ddd: '11', zipHead: '0', weight: 14 },
  { city: 'Campinas', state: 'SP', ddd: '19', zipHead: '1', weight: 4 },
  { city: 'Santo André', state: 'SP', ddd: '11', zipHead: '0', weight: 3 },
  { city: 'Guarulhos', state: 'SP', ddd: '11', zipHead: '0', weight: 3 },
  { city: 'Ribeirão Preto', state: 'SP', ddd: '16', zipHead: '1', weight: 3 },
  { city: 'Santos', state: 'SP', ddd: '13', zipHead: '1', weight: 3 },
  { city: 'Rio de Janeiro', state: 'RJ', ddd: '21', zipHead: '2', weight: 10 },
  { city: 'Niterói', state: 'RJ', ddd: '21', zipHead: '2', weight: 3 },
  { city: 'Petrópolis', state: 'RJ', ddd: '24', zipHead: '2', weight: 3 },
  { city: 'Belo Horizonte', state: 'MG', ddd: '31', zipHead: '3', weight: 7 },
  { city: 'Uberlândia', state: 'MG', ddd: '34', zipHead: '3', weight: 3 },
  { city: 'Juiz de Fora', state: 'MG', ddd: '32', zipHead: '3', weight: 3 },
  { city: 'Salvador', state: 'BA', ddd: '71', zipHead: '4', weight: 6 },
  { city: 'Feira de Santana', state: 'BA', ddd: '75', zipHead: '4', weight: 2 },
  { city: 'Porto Seguro', state: 'BA', ddd: '73', zipHead: '4', weight: 2 },
  { city: 'Curitiba', state: 'PR', ddd: '41', zipHead: '8', weight: 5 },
  { city: 'Londrina', state: 'PR', ddd: '43', zipHead: '8', weight: 2 },
  { city: 'Foz do Iguaçu', state: 'PR', ddd: '45', zipHead: '8', weight: 1 },
  { city: 'Porto Alegre', state: 'RS', ddd: '51', zipHead: '9', weight: 4 },
  { city: 'Caxias do Sul', state: 'RS', ddd: '54', zipHead: '9', weight: 1 },
  { city: 'Florianópolis', state: 'SC', ddd: '48', zipHead: '8', weight: 3 },
  { city: 'Joinville', state: 'SC', ddd: '47', zipHead: '8', weight: 1 },
  { city: 'Recife', state: 'PE', ddd: '81', zipHead: '5', weight: 3 },
  { city: 'Olinda', state: 'PE', ddd: '81', zipHead: '5', weight: 1 },
  { city: 'Fortaleza', state: 'CE', ddd: '85', zipHead: '6', weight: 3 },
  { city: 'Brasília', state: 'DF', ddd: '61', zipHead: '7', weight: 2 },
  { city: 'Goiânia', state: 'GO', ddd: '62', zipHead: '7', weight: 2 },
  { city: 'Vitória', state: 'ES', ddd: '27', zipHead: '2', weight: 2 },
  { city: 'Manaus', state: 'AM', ddd: '92', zipHead: '6', weight: 2 },
  { city: 'Belém', state: 'PA', ddd: '91', zipHead: '6', weight: 2 },
  { city: 'Cuiabá', state: 'MT', ddd: '65', zipHead: '7', weight: 1 },
  { city: 'Rio Branco', state: 'AC', ddd: '68', zipHead: '6', weight: 2 },
];

const LOCATION_TABLE: WeightedEntries<Location> = LOCATIONS.map(
  (location) => [location, location.weight] as const,
);

function phoneFor(ddd: string): string {
  return `(${ddd}) 9${randInt(1000, 9999)}-${randInt(1000, 9999)}`;
}

function zipFor(head: string): string {
  return `${head}${randInt(1000, 9999)}-${randInt(100, 999)}`;
}

function cpfCheckDigit(digits: readonly number[], startWeight: number): number {
  let sum = 0;
  digits.forEach((digit, index) => {
    sum += digit * (startWeight - index);
  });
  const remainder = (sum * 10) % 11;
  return remainder === 10 ? 0 : remainder;
}

/** A syntactically valid CPF (correct check digits) so the UI can format it. */
function cpf(): string {
  const digits: number[] = Array.from({ length: 9 }, () => randInt(0, 9));
  digits.push(cpfCheckDigit(digits, 10));
  digits.push(cpfCheckDigit(digits, 11));
  const text = digits.join('');
  return `${text.slice(0, 3)}.${text.slice(3, 6)}.${text.slice(6, 9)}-${text.slice(9)}`;
}

// ---------------------------------------------------------------------------
// Demand curve
// ---------------------------------------------------------------------------

/** Sunday and Saturday are quiet; Monday to Wednesday carry the week. */
const WEEKDAY_FACTORS: readonly number[] = [0.72, 1.24, 1.26, 1.16, 1.04, 0.92, 0.68];

interface Spike {
  center: number;
  halfWidth: number;
  peak: number;
}

const SPIKES: readonly Spike[] = [
  // Promo week roughly 45 days ago.
  { center: WINDOW_DAYS - 1 - 45, halfWidth: 3.5, peak: 2.15 },
  // Second push roughly 12 days ago.
  { center: WINDOW_DAYS - 1 - 12, halfWidth: 3, peak: 2.35 },
];

function spikeFactor(dayIndex: number): number {
  let factor = 1;
  for (const spike of SPIKES) {
    const distance = Math.abs(dayIndex - spike.center);
    if (distance > spike.halfWidth) continue;
    const bell = Math.cos((distance / spike.halfWidth) * (Math.PI / 2));
    factor *= 1 + (spike.peak - 1) * bell;
  }
  return factor;
}

const HOUR_TABLE: WeightedEntries<number> = [
  0.4, 0.25, 0.15, 0.1, 0.1, 0.15, 0.3, 0.6, 1.0, 1.6, 2.0, 2.1, 1.7, 1.6, 2.0, 2.1, 2.0, 1.8,
  1.7, 2.2, 2.6, 2.5, 1.8, 1.0,
].map((weight, hour) => [hour, weight] as const);

function placedAtFor(dayIndex: number): Date {
  const base = dayDate(dayIndex);
  const stamp = new Date(
    base.getFullYear(),
    base.getMonth(),
    base.getDate(),
    weightedPick(HOUR_TABLE),
    randInt(0, 59),
    randInt(0, 59),
  );
  // Today's orders must not land in the future.
  return stamp.getTime() > NOW.getTime()
    ? new Date(NOW.getTime() - randInt(3, 180) * 60_000)
    : stamp;
}

/**
 * The number of orders per day: a cubic growth trend x weekday rhythm x promo
 * spikes x a little noise. The trend amplitude is solved numerically so that the
 * last 30 days come out ~35% ahead of the 30 before them, spikes included.
 */
function buildDailyOrderCounts(targetGrowth: number): number[] {
  const noise = Array.from({ length: WINDOW_DAYS }, () => 0.86 + rand() * 0.28);
  const shape = Array.from(
    { length: WINDOW_DAYS },
    (_unused, day) => WEEKDAY_FACTORS[dayDate(day).getDay()] * spikeFactor(day) * noise[day],
  );

  const weightsFor = (amplitude: number): number[] =>
    shape.map((factor, day) => (1 + amplitude * (day / (WINDOW_DAYS - 1)) ** 3) * factor);

  const growthAt = (amplitude: number): number => {
    const weights = weightsFor(amplitude);
    const sum = (from: number, to: number): number =>
      weights.slice(from, to).reduce((acc, value) => acc + value, 0);
    const previous = sum(WINDOW_DAYS - 60, WINDOW_DAYS - 30);
    return previous === 0 ? 0 : sum(WINDOW_DAYS - 30, WINDOW_DAYS) / previous;
  };

  let low = 0;
  let high = 24;
  for (let step = 0; step < 60; step += 1) {
    const mid = (low + high) / 2;
    if (growthAt(mid) < targetGrowth) low = mid;
    else high = mid;
  }

  const weights = weightsFor((low + high) / 2);
  const total = weights.reduce((acc, value) => acc + value, 0);
  const exact = weights.map((weight) => (ORDER_COUNT * weight) / total);
  const counts = exact.map((value) => Math.floor(value));

  // Largest remainder, so the daily counts add up to exactly ORDER_COUNT.
  let remaining = ORDER_COUNT - counts.reduce((acc, value) => acc + value, 0);
  const byRemainder = exact
    .map((value, day) => ({ day, remainder: value - Math.floor(value) }))
    .sort((a, b) => b.remainder - a.remainder);

  let cursor = 0;
  while (remaining > 0 && byRemainder.length > 0) {
    counts[byRemainder[cursor % byRemainder.length].day] += 1;
    cursor += 1;
    remaining -= 1;
  }

  return counts;
}

// ---------------------------------------------------------------------------
// In-memory model
// ---------------------------------------------------------------------------

interface BuiltVariant {
  externalId: string;
  productExternalId: string;
  productIndex: number;
  productName: string;
  name: string;
  sku: string;
  priceCents: number;
  costCents: number;
  compareAtCents: number | null;
  stock: number;
  position: number;
  attributes: Record<string, string> | null;
  weightKg: number;
  createdAt: Date;
  updatedAt: Date;
}

interface BuiltProduct {
  entry: CatalogEntry;
  index: number;
  externalId: string;
  createdAt: Date;
  updatedAt: Date;
  publishedAt: Date | null;
  variants: BuiltVariant[];
}

interface BuiltCustomer {
  index: number;
  externalId: string;
  name: string;
  email: string;
  phone: string;
  document: string | null;
  acceptsMarketing: boolean;
  location: Location;
  loyalty: number;
  firstOrderAt: Date | null;
  lastOrderAt: Date | null;
  createdAt: Date;
}

interface BuiltOrder {
  externalId: string;
  customerIndex: number | null;
  row: Prisma.OrderCreateManyInput;
  items: Omit<Prisma.OrderItemCreateManyInput, 'orderId'>[];
  placedAt: Date;
  totalCents: number;
  countsAsRevenue: boolean;
  isRepeatPurchase: boolean;
  /** The influencer code used, if any — drives OrderCoupon and the commission. */
  couponCode: string | null;
  couponDiscountCents: number;
  subtotalCents: number;
  discountCents: number;
}

function buildCatalog(): BuiltProduct[] {
  const products: BuiltProduct[] = CATALOG.map((entry, index) => {
    const externalId = `demo-p-${String(index + 1).padStart(2, '0')}`;
    const createdAt = daysAgo(randInt(60, 420));
    const updatedAt = latest([createdAt, daysAgo(randInt(1, 45))]);
    const publishedAt = entry.status === 'DRAFT' ? null : addDays(createdAt, randInt(0, 3));

    const isApparel = APPAREL_CATEGORIES.includes(entry.category);
    const basePriceCents = toCents(entry.price);
    const onPromotion = chance(0.2);
    const largeSizeSurcharge = isApparel && chance(0.25) ? 1000 : 0;

    // O custo é do PRODUTO, não da variação.
    //
    // Sorteá-lo dentro de `makeVariant` dava um custo diferente para cada
    // tamanho da mesma camiseta — o P a R$ 35,71 e o GG a R$ 41,86 sobre o mesmo
    // preço de R$ 89,90, sem nada no mundo explicando a diferença. É o tipo de
    // dado que faz o operador desconfiar da tela e não do dado.
    const thin = entry.status === 'ACTIVE' && index % THIN_MARGIN_EVERY === 0;
    const [ratioMin, ratioMax] = thin ? THIN_COST_RATIO : COST_RATIO[entry.category];
    const costRatio = ratioMin + rand() * (ratioMax - ratioMin);
    const baseCostCents = Math.round(basePriceCents * costRatio);

    const variants: BuiltVariant[] = [];

    const makeVariant = (
      suffix: string,
      name: string,
      priceCents: number,
      attributes: Record<string, string> | null,
      position: number,
    ): BuiltVariant => ({
      externalId: `demo-v-${index + 1}-${position + 1}`,
      productExternalId: externalId,
      productIndex: index,
      productName: entry.name,
      name,
      sku: `${entry.skuBase}-${suffix}`,
      priceCents,
      // O GG que custa R$ 10 mais caro leva mais tecido, e só isso muda o custo
      // dele em relação aos outros tamanhos.
      costCents: baseCostCents + Math.round((priceCents - basePriceCents) * 0.45),
      compareAtCents: onPromotion ? priceCents + 2000 : null,
      stock: 0, // assigned by allocateStock()
      position,
      attributes,
      weightKg: CATEGORY_WEIGHT_KG[entry.category],
      createdAt,
      updatedAt,
    });

    if (isApparel) {
      SIZES.forEach((size, position) => {
        const priceCents = basePriceCents + (size === 'GG' ? largeSizeSurcharge : 0);
        const attributes: Record<string, string> = { Tamanho: size };
        if (entry.color) attributes.Cor = entry.color;
        const label = entry.color ? `${size} / ${entry.color}` : size;
        variants.push(makeVariant(size, label, priceCents, attributes, position));
      });
    } else {
      variants.push(makeVariant('UN', 'Único', basePriceCents, null, 0));
    }

    return { entry, index, externalId, createdAt, updatedAt, publishedAt, variants };
  });

  // O estoque não é alocado aqui: ele depende dos pedidos, que ainda não
  // existem. Ver `allocateStockFromDemand`, chamada em `main` depois deles.
  return products;
}

/**
 * O estoque sai da DEMANDA de cada variação, não de um sorteio.
 *
 * `randInt(6, 60)` deixava 8.531 unidades em 326 variações — R$ 325 mil a custo
 * numa loja que fatura R$ 40 mil por mês, ou dezesseis meses de cobertura. E não
 * tinha relação nenhuma com o que cada peça vende: havia variações com 59
 * unidades que nunca venderam nada, o que enchia a tela de capital parado de
 * dinheiro que nenhuma loja desse porte teria imobilizado.
 *
 * Aqui a conta é a que um dono faz: quantas dessa peça eu vendo por mês, e
 * quantos meses eu quero ter na mão. As que nunca venderam ficam com o resto de
 * uma compra que não deu certo — duas, três peças —, e não com dois meses de um
 * giro que não existe.
 *
 * As faltas são plantadas entre as que MAIS vendem, de propósito: a fila de
 * reposição tem que ser a fila dos campeões, senão a tela manda repor o que não
 * sai.
 */
function allocateStockFromDemand(
  variants: readonly BuiltVariant[],
  orders: readonly BuiltOrder[],
): void {
  // Noventa dias para CLASSIFICAR, trinta para dimensionar.
  //
  // Trinta dias é janela curta demais para dizer que uma variação "não vende":
  // com 511 peças por mês espalhadas em 326 variações, quase metade do catálogo
  // não vende nada num mês qualquer sem por isso ser peça morta. Classificar por
  // trinta dias jogava 140 variações no balde da sobra e enchia a tela de
  // estoque baixo.
  const since90 = daysAgo(90).getTime();
  const sold90 = new Map<string, number>();

  for (const order of orders) {
    if (!order.countsAsRevenue) continue;
    if (order.placedAt.getTime() < since90) continue;

    for (const item of order.items) {
      const key = item.externalVariantId;
      if (typeof key !== 'string') continue;
      sold90.set(key, (sold90.get(key) ?? 0) + (item.quantity ?? 0));
    }
  }

  /** Ritmo mensal daquela variação, medido no trimestre. */
  const soldPerMonth = new Map<string, number>(
    [...sold90.entries()].map(([key, units]) => [key, units / 3]),
  );

  for (const variant of variants) {
    const monthly = soldPerMonth.get(variant.externalId) ?? 0;

    if (monthly === 0) {
      // O que não vende não é reposto: fica a sobra da última compra. Uma parte
      // já acabou, e o resto é o punhado de peças que a tela de capital parado
      // existe para mostrar.
      variant.stock = chance(0.2) ? 0 : randInt(2, 6);
      continue;
    }

    // Cobertura em meses, com um PISO por SKU.
    //
    // Só a cobertura não basta e a primeira versão desta função provou: 326
    // variações vendendo 511 peças por mês dão 1,6 peça por variação, então
    // uma cobertura de um a dois meses punha quase todo o catálogo em uma a
    // quatro unidades — abaixo do limite de estoque baixo da própria loja.
    // O painel passava a dizer 90 variações zeradas, 225 baixas e 11 em ordem,
    // que é tão falso quanto os dezesseis meses que havia antes.
    //
    // Nenhuma loja de camiseta compra 1,6 peça de um tamanho: ela compra uma
    // dúzia e aceita carregar mais meses de cobertura por isso. Com 326 SKUs, a
    // cobertura AGREGADA de três a quatro meses é a consequência aritmética de
    // ter todos os tamanhos na prateleira, e não um exagero.
    // O piso tem que ficar ACIMA do limite de estoque baixo da loja, senão a
    // aritmética coloca o catálogo inteiro em alerta: com piso 5 e o limite em 5,
    // o painel dizia 86 variações zeradas e 128 baixas contra 112 em ordem.
    // Ninguém compra 1,6 peça de um tamanho; compra-se meia dúzia.
    const cover = 1.2 + rand();
    const floor = LOW_STOCK_THRESHOLD + randInt(1, 3);
    variant.stock = Math.max(floor, Math.round(monthly * cover));
  }

  // As faltas: entre os campeões, que é onde uma falta dói e onde ela aparece.
  const ranked = [...variants]
    .filter((variant) => (soldPerMonth.get(variant.externalId) ?? 0) > 0)
    .sort(
      (a, b) =>
        (soldPerMonth.get(b.externalId) ?? 0) - (soldPerMonth.get(a.externalId) ?? 0),
    );

  const outOfStock = Math.round(ranked.length * 0.05);
  const lowStock = Math.round(ranked.length * 0.08);

  ranked.slice(0, outOfStock).forEach((variant) => {
    variant.stock = 0;
  });
  ranked.slice(outOfStock, outOfStock + lowStock).forEach((variant) => {
    variant.stock = randInt(1, LOW_STOCK_THRESHOLD);
  });
}

function buildCustomers(): BuiltCustomer[] {
  const usedNames = new Set<string>();
  const usedEmails = new Set<string>();
  const customers: BuiltCustomer[] = [];

  while (customers.length < CUSTOMER_COUNT) {
    const first = pick(FIRST_NAMES);
    const surname = pick(SURNAMES);
    const middle = chance(0.4) ? ` ${pick(SURNAMES)}` : '';
    const name = `${first}${middle} ${surname}`;
    if (usedNames.has(name)) continue;
    usedNames.add(name);

    const localBase = weightedPick([
      [`${slug(first)}.${slug(surname)}`, 5],
      [`${slug(first)}${slug(surname)}`, 3],
      [`${slug(first)}.${slug(surname)}${randInt(70, 99)}`, 2],
      [`${slug(first)}${randInt(1, 899)}`, 1],
    ] as const);

    const domain = weightedPick(EMAIL_DOMAINS);
    let email = `${localBase}@${domain}`;
    let attempt = 2;
    while (usedEmails.has(email)) {
      email = `${localBase}${attempt}@${domain}`;
      attempt += 1;
    }
    usedEmails.add(email);

    const location = weightedPick(LOCATION_TABLE);

    customers.push({
      index: customers.length,
      externalId: `demo-c-${String(customers.length + 1).padStart(3, '0')}`,
      name,
      email,
      phone: phoneFor(location.ddd),
      document: chance(0.55) ? cpf() : null,
      acceptsMarketing: chance(0.65),
      location,
      // Skewed low: most people buy once or twice, a handful come back often.
      loyalty: 1 + rand() ** 2.2 * 9,
      firstOrderAt: null,
      lastOrderAt: null,
      createdAt: NOW,
    });
  }

  return customers;
}

/**
 * The store's real influencer programme: two coupons, each giving the customer
 * 10% off and owing the influencer 10% of that discount back.
 */
const DEMO_PARTNERS = [
  {
    key: 'emanandoaxe',
    name: 'Emanando Axé',
    handle: 'emanandoaxe',
    email: 'contato@emanandoaxe.com.br',
    phone: '(11) 98812-4477',
    couponCode: 'emanandoaxe',
  },
  {
    key: 'jotinhaumbanda',
    name: 'Jotinha Umbanda',
    handle: 'jotinhaumbanda',
    email: 'parcerias@jotinhaumbanda.com.br',
    phone: '(21) 99145-3320',
    couponCode: 'jotinhaumbanda',
  },
] as const;

const COUPON_DISCOUNT_PERCENT = 10;
const COUPON_COMMISSION_PERCENT = 10;
/** Share of orders that came through an influencer's code. */
const COUPON_ORDER_RATE = 0.17;
/** The classic Brazilian "pague no Pix e ganhe 5%". */
const PIX_DISCOUNT_PERCENT = 5;

const CARD_BRANDS: WeightedEntries<string> = [
  ['Visa', 5],
  ['Mastercard', 5],
  ['Elo', 2],
  ['American Express', 1],
  ['Hipercard', 1],
] as const;

/**
 * Starting fee rules for a Brazilian store. Deliberately realistic but clearly
 * labelled as estimates — the operator has to confirm them with their acquirer,
 * because no storefront API reports what the processor actually charges.
 */
const DEMO_FEE_RULES = [
  { label: 'Pix (estimativa)', method: 'PIX', percentFee: 0.99, fixedFee: 0, priority: 0, installmentsMin: null, installmentsMax: null },
  { label: 'Débito (estimativa)', method: 'DEBIT_CARD', percentFee: 1.99, fixedFee: 0, priority: 0, installmentsMin: null, installmentsMax: null },
  { label: 'Crédito à vista (estimativa)', method: 'CREDIT_CARD', percentFee: 3.99, fixedFee: 0.39, priority: 10, installmentsMin: 1, installmentsMax: 1 },
  { label: 'Crédito 2x a 6x (estimativa)', method: 'CREDIT_CARD', percentFee: 4.59, fixedFee: 0.39, priority: 10, installmentsMin: 2, installmentsMax: 6 },
  { label: 'Crédito 7x a 12x (estimativa)', method: 'CREDIT_CARD', percentFee: 5.29, fixedFee: 0.39, priority: 10, installmentsMin: 7, installmentsMax: 12 },
  { label: 'Boleto (estimativa)', method: 'BOLETO', percentFee: 0, fixedFee: 3.49, priority: 0, installmentsMin: null, installmentsMax: null },
] as const;

const PAYMENT_GATEWAYS: Record<string, WeightedEntries<string>> = {
  pix: [
    ['Mercado Pago', 5],
    ['Pagar.me', 3],
    ['PagSeguro', 2],
  ] as const,
  credit_card: [
    ['Mercado Pago', 4],
    ['PagSeguro', 3],
    ['Pagar.me', 2],
    ['Cielo', 1],
  ] as const,
  boleto: [
    ['Mercado Pago', 3],
    ['PagSeguro', 2],
  ] as const,
};

/**
 * De onde veio a venda.
 *
 * A vitrine é a maioria esmagadora e entra como `null` — nenhuma plataforma
 * informa canal, e é justamente por isso que o campo existe. Mas uma loja que
 * também vende por direct e em feira precisa aparecer no treino, senão as regras
 * de custo condicionadas a canal nunca incidem sobre nada e o operador não vê a
 * diferença quando liga ou desliga uma delas.
 */
const ORDER_CHANNEL_MIX: WeightedEntries<string | null> = [
  [null, 78],
  ['INSTAGRAM', 11],
  ['WHATSAPP', 7],
  ['IN_PERSON', 4],
] as const;

const SHIPPING_METHODS: WeightedEntries<string> = [
  ['Correios PAC', 8],
  ['Correios SEDEX', 5],
  ['Jadlog .Package', 3],
  ['Correios Mini Envios', 2],
] as const;

function trackingCode(): string {
  return `${pick(['OM', 'PB', 'NL', 'JZ', 'OF'])}${randInt(100000000, 999999999)}BR`;
}

type OrderOutcome = 'PAID_CLOSED' | 'PAID_PREPARING' | 'PENDING' | 'CANCELLED' | 'REFUNDED';

const OUTCOME_MIX: readonly (readonly [OrderOutcome, number])[] = [
  ['PAID_CLOSED', 0.78],
  ['PAID_PREPARING', 0.09],
  ['PENDING', 0.07],
  ['CANCELLED', 0.04],
  ['REFUNDED', 0.02],
] as const;

/**
 * Exact counts rather than a per-order roll, drawn from a stream of their own.
 *
 * The growth curve is calibrated by generating the order book several times and
 * keeping the closest match. If the status of each order were rolled from the
 * main stream, that search would quietly select for books with more cancelled
 * and unpaid orders in the earlier window — the mix would drift well away from
 * the one asked for. Pinning the plan to its own seed keeps it out of the search.
 */
function buildOutcomePlan(): OrderOutcome[] {
  const previousStream = rand;
  resetStream(LIFECYCLE_SEED);

  const plan: OrderOutcome[] = [];
  OUTCOME_MIX.forEach(([outcome, share], index) => {
    const count =
      index === OUTCOME_MIX.length - 1
        ? ORDER_COUNT - plan.length
        : Math.round(share * ORDER_COUNT);
    for (let n = 0; n < count; n += 1) plan.push(outcome);
  });

  const shuffled = shuffle(plan);
  rand = previousStream;
  return shuffled;
}

function buildOrders(
  products: readonly BuiltProduct[],
  customers: BuiltCustomer[],
  targetGrowth: number,
): BuiltOrder[] {
  resetStream(ORDERS_SEED);
  for (const customer of customers) {
    customer.firstOrderAt = null;
    customer.lastOrderAt = null;
  }

  const sellable = products.filter(
    (product) => product.entry.status === 'ACTIVE' && product.entry.popularity > 0,
  );
  const productTable: WeightedEntries<BuiltProduct> = sellable.map(
    (product) => [product, product.entry.popularity] as const,
  );
  const sizeTable: WeightedEntries<number> = [
    [0, 15],
    [1, 32],
    [2, 33],
    [3, 20],
  ] as const;

  const dailyCounts = buildDailyOrderCounts(targetGrowth);
  const outcomePlan = buildOutcomePlan();
  const orders: BuiltOrder[] = [];
  const buyers: number[] = [];
  let newCustomerCursor = 0;
  let orderNumber = 1000;

  for (let day = 0; day < WINDOW_DAYS; day += 1) {
    for (let n = 0; n < dailyCounts[day]; n += 1) {
      const placedAt = placedAtFor(day);
      const sequence = orders.length;

      // --- who bought ----------------------------------------------------
      // New sign-ups are consumed in step with order volume, so every window of
      // the dashboard shows both new and returning customers.
      const targetNewCustomers = Math.min(
        CUSTOMER_COUNT,
        Math.round(((sequence + 1) / ORDER_COUNT) * CUSTOMER_COUNT),
      );

      let customer: BuiltCustomer | null = null;
      let isRepeatPurchase = false;

      if (!chance(GUEST_ORDER_RATE)) {
        if (newCustomerCursor < targetNewCustomers) {
          customer = customers[newCustomerCursor];
          newCustomerCursor += 1;
          buyers.push(customer.index);
        } else if (buyers.length > 0) {
          customer = weightedPick(
            buyers.map((index) => [customers[index], customers[index].loyalty] as const),
          );
          isRepeatPurchase = true;
        } else if (newCustomerCursor < CUSTOMER_COUNT) {
          customer = customers[newCustomerCursor];
          newCustomerCursor += 1;
          buyers.push(customer.index);
        }
      }

      if (customer) {
        customer.firstOrderAt = customer.firstOrderAt
          ? earliest(customer.firstOrderAt, placedAt)
          : placedAt;
        customer.lastOrderAt = customer.lastOrderAt
          ? latest([customer.lastOrderAt, placedAt])
          : placedAt;
      }

      // --- what they bought ----------------------------------------------
      const lineCount = weightedPick([
        [1, 45],
        [2, 30],
        [3, 17],
        [4, 8],
      ] as const);

      const takenVariants = new Set<string>();
      const items: Omit<Prisma.OrderItemCreateManyInput, 'orderId'>[] = [];
      let subtotalCents = 0;

      for (let line = 0; line < lineCount; line += 1) {
        let variant: BuiltVariant | null = null;
        for (let attempt = 0; attempt < 8 && !variant; attempt += 1) {
          const product = weightedPick(productTable);
          const candidate =
            product.variants.length > 1
              ? product.variants[Math.min(weightedPick(sizeTable), product.variants.length - 1)]
              : product.variants[0];
          if (!takenVariants.has(candidate.externalId)) variant = candidate;
        }
        if (!variant) continue;

        takenVariants.add(variant.externalId);
        const quantity = weightedPick([
          [1, 70],
          [2, 22],
          [3, 8],
        ] as const);
        const lineTotal = variant.priceCents * quantity;
        subtotalCents += lineTotal;

        items.push({
          externalId: `demo-oi-${orderNumber}-${line + 1}`,
          externalProductId: variant.productExternalId,
          externalVariantId: variant.externalId,
          name: variant.productName,
          variantName: variant.name,
          sku: variant.sku,
          imageUrl: null,
          unitPrice: decimal(variant.priceCents),
          quantity,
          total: decimal(lineTotal),
          createdAt: placedAt,
          updatedAt: placedAt,
        });
      }

      if (items.length === 0) continue;

      // --- lifecycle and payment -------------------------------------------
      // Chosen before the money because the Pix discount depends on it.
      const ageDays = (NOW.getTime() - placedAt.getTime()) / DAY_MS;
      let outcome = outcomePlan[sequence] ?? 'PAID_CLOSED';

      // An order placed two days ago has not been delivered yet.
      if ((outcome === 'PAID_CLOSED' || outcome === 'REFUNDED') && ageDays < 2.5 && chance(0.6)) {
        outcome = 'PAID_PREPARING';
      }

      const paymentMethod =
        outcome === 'PENDING'
          ? weightedPick([
              ['boleto', 6],
              ['pix', 4],
            ] as const)
          : weightedPick([
              ['pix', 46],
              ['credit_card', 40],
              ['boleto', 14],
            ] as const);
      const gateway = weightedPick(PAYMENT_GATEWAYS[paymentMethod]);

      const paymentMethodKind =
        paymentMethod === 'pix'
          ? 'PIX'
          : paymentMethod === 'credit_card'
            ? 'CREDIT_CARD'
            : 'BOLETO';
      const cardBrand = paymentMethod === 'credit_card' ? weightedPick(CARD_BRANDS) : null;
      const installments =
        paymentMethod === 'credit_card'
          ? weightedPick([
              [1, 40],
              [2, 12],
              [3, 16],
              [4, 8],
              [6, 12],
              [10, 5],
              [12, 7],
            ] as const)
          : null;

      // --- money -----------------------------------------------------------
      // Two discounts with different meanings: the coupon is what an influencer
      // gave away (and gets paid a commission on), the gateway discount is what
      // the store gave to steer the customer to Pix. The profit engine treats
      // them differently, so they are stored separately.
      const couponCode = chance(COUPON_ORDER_RATE)
        ? pick(DEMO_PARTNERS).couponCode
        : null;
      const couponDiscountCents = couponCode
        ? Math.round((subtotalCents * COUPON_DISCOUNT_PERCENT) / 100)
        : 0;
      const gatewayDiscountCents =
        paymentMethod === 'pix'
          ? Math.round(((subtotalCents - couponDiscountCents) * PIX_DISCOUNT_PERCENT) / 100)
          : 0;
      const discountCents = couponDiscountCents + gatewayDiscountCents;

      const netCents = subtotalCents - discountCents;
      const shippingCents =
        netCents >= 19900
          ? 0
          : weightedPick([
              [0, 1],
              [1290, 2],
              [1690, 3],
              [1990, 4],
              [2290, 3],
              [2490, 2],
              [2990, 1],
            ] as const);
      const totalCents = netCents + shippingCents;

      const paidAt =
        outcome === 'PENDING' || outcome === 'CANCELLED'
          ? null
          : earliest(
              paymentMethod === 'boleto'
                ? addHours(placedAt, randInt(4, 48))
                : addHours(placedAt, randInt(0, 2) + rand()),
              NOW,
            );

      let status: OrderStatus = 'OPEN';
      let paymentStatus: PaymentStatus = 'PENDING';
      let fulfillmentStatus: FulfillmentStatus = 'UNPACKED';
      let closedAt: Date | null = null;
      let cancelledAt: Date | null = null;
      let trackingNumber: string | null = null;

      if (outcome === 'PAID_CLOSED' || outcome === 'REFUNDED') {
        const paid = paidAt ?? placedAt;
        const delivered = addDays(paid, randInt(3, 11));
        status = 'CLOSED';
        paymentStatus = outcome === 'REFUNDED' ? 'REFUNDED' : 'PAID';
        trackingNumber = trackingCode();

        if (delivered.getTime() > NOW.getTime()) {
          fulfillmentStatus = 'SHIPPED';
          closedAt = new Date(
            Math.max(NOW.getTime() - randInt(1, 36) * HOUR_MS, paid.getTime() + HOUR_MS),
          );
        } else {
          fulfillmentStatus = 'DELIVERED';
          closedAt = delivered;
        }
        closedAt = earliest(closedAt, NOW);
      } else if (outcome === 'PAID_PREPARING') {
        status = 'OPEN';
        paymentStatus = 'PAID';
        fulfillmentStatus = weightedPick([
          ['UNPACKED', 3],
          ['PACKED', 3],
          ['UNSHIPPED', 2],
          ['PARTIALLY_FULFILLED', 1],
        ] as const);
      } else if (outcome === 'PENDING') {
        status = 'OPEN';
        paymentStatus = 'PENDING';
        fulfillmentStatus = 'UNPACKED';
      } else {
        status = 'CANCELLED';
        paymentStatus = 'VOIDED';
        fulfillmentStatus = 'UNPACKED';
        cancelledAt = earliest(addHours(placedAt, randInt(1, 72)), NOW);
      }

      const guestFirst = pick(FIRST_NAMES);
      const guestLast = pick(SURNAMES);
      const location = customer ? customer.location : weightedPick(LOCATION_TABLE);
      const contactName = customer ? customer.name : `${guestFirst} ${guestLast}`;
      const contactEmail = customer
        ? customer.email
        : `${slug(guestFirst)}.${slug(guestLast)}${randInt(10, 99)}@${weightedPick(EMAIL_DOMAINS)}`;
      const contactPhone = customer ? customer.phone : phoneFor(location.ddd);

      const touchedAt = latest(
        [placedAt, paidAt, cancelledAt, closedAt].filter((date): date is Date => date !== null),
      );
      const externalId = `demo-o-${orderNumber}`;
      const orderChannel = weightedPick(ORDER_CHANNEL_MIX);
      const row: Prisma.OrderCreateManyInput = {
        storeId: '', // filled in once the demo store id is known
        externalId,
        number: orderNumber,
        customerId: null, // filled in after customers are inserted
        contactName,
        contactEmail,
        contactPhone,
        status,
        paymentStatus,
        fulfillmentStatus,
        subtotal: decimal(subtotalCents),
        discount: decimal(discountCents),
        discountCoupon: decimal(couponDiscountCents),
        discountGateway: decimal(gatewayDiscountCents),
        shipping: decimal(shippingCents),
        tax: '0.00',
        total: decimal(totalCents),
        currency: 'BRL',
        gateway,
        paymentMethod,
        paymentMethodKind,
        cardBrand,
        installments,
        channel: orderChannel as never,
        shippingMethod:
          shippingCents === 0 && netCents < 19900
            ? 'Retirada na loja'
            : weightedPick(SHIPPING_METHODS),
        shippingCity: location.city,
        shippingState: location.state,
        shippingZip: zipFor(location.zipHead),
        shippingCountry: 'BR',
        trackingNumber,
        placedAt,
        paidAt,
        cancelledAt,
        closedAt,
        externalCreatedAt: placedAt,
        externalUpdatedAt: touchedAt,
        createdAt: placedAt,
        updatedAt: touchedAt,
      };

      orders.push({
        externalId,
        customerIndex: customer ? customer.index : null,
        row,
        items,
        placedAt,
        totalCents,
        countsAsRevenue: isRevenueOrder({ status, paymentStatus }),
        isRepeatPurchase,
        couponCode,
        couponDiscountCents,
        subtotalCents,
        discountCents,
      });

      orderNumber += 1;
    }
  }

  // Registration always precedes the first purchase; people who never bought
  // still signed up at some point in the window.
  for (const customer of customers) {
    customer.createdAt = customer.firstOrderAt
      ? addDays(customer.firstOrderAt, -randInt(0, 12))
      : daysAgo(randInt(1, WINDOW_DAYS));
    if (customer.createdAt.getTime() > NOW.getTime()) customer.createdAt = NOW;
  }

  return orders;
}

/** Revenue orders in a window expressed in days before now: (30, 0) = last 30 days. */
function revenueOrdersBetween(
  orders: readonly BuiltOrder[],
  fromDaysAgo: number,
  toDaysAgo: number,
): BuiltOrder[] {
  return orders.filter((order) => {
    if (!order.countsAsRevenue) return false;
    const age = (NOW.getTime() - order.placedAt.getTime()) / DAY_MS;
    return age >= toDaysAgo && age < fromDaysAgo;
  });
}

const sumTotals = (orders: readonly BuiltOrder[]): number =>
  orders.reduce((acc, order) => acc + order.totalCents, 0);

interface GrowthSample {
  revenue: number;
  orders: number;
}

function realizedGrowth(orders: readonly BuiltOrder[]): GrowthSample {
  const current = revenueOrdersBetween(orders, 30, 0);
  const previous = revenueOrdersBetween(orders, 60, 30);
  const previousRevenue = sumTotals(previous);

  return {
    revenue: previousRevenue === 0 ? 0 : sumTotals(current) / previousRevenue,
    orders: previous.length === 0 ? 0 : current.length / previous.length,
  };
}

/** Revenue is what the headline shows; order count is kept close so AOV stays sane. */
function calibrationError(sample: GrowthSample): number {
  return (
    Math.abs(sample.revenue - TARGET_MONTHLY_GROWTH) +
    0.6 * Math.abs(sample.orders - TARGET_MONTHLY_GROWTH)
  );
}

/**
 * Shaping the daily order *counts* to +35% is not enough: integer allocation,
 * the payment-status draw and the spread of order values all move the figure the
 * dashboard actually displays. Worse, nudging the curve reshuffles every draw
 * downstream, so the realized growth is a jagged function of the target and a
 * proportional correction just oscillates.
 *
 * So the curve is swept instead: generate the whole order book at each candidate
 * shape and keep the one whose realized revenue growth lands closest to target,
 * preferring the gentlest curve among near-ties. Each pass restarts the stream,
 * so the winner is fully reproducible.
 */
function buildCalibratedOrders(
  products: readonly BuiltProduct[],
  customers: BuiltCustomer[],
): BuiltOrder[] {
  const debug = Boolean(process.env.SEED_DEBUG);
  let bestError = Number.POSITIVE_INFINITY;
  let bestCurve = TARGET_MONTHLY_GROWTH;
  let found = false;

  const evaluate = (curve: number): number => {
    const orders = buildOrders(products, customers, curve);
    const growth = realizedGrowth(orders);
    const error = calibrationError(growth);

    if (debug) {
      console.log(
        `  [calibration] curve=${curve.toFixed(3)} revenue=${growth.revenue.toFixed(4)} orders=${growth.orders.toFixed(4)} error=${error.toFixed(4)}`,
      );
    }

    if (error < bestError) {
      bestError = error;
      bestCurve = curve;
      found = true;
    }
    return error;
  };

  // Coarse pass to find the region, then a fine pass around it.
  for (let curve = 1.1; curve <= 2.0 + 1e-9 && bestError > 0.01; curve += 0.05) {
    evaluate(curve);
  }
  const anchor = bestCurve;
  for (let step = -9; step <= 9 && bestError > 0.01; step += 1) {
    const curve = anchor + step * 0.005;
    if (step !== 0 && curve >= 1.05) evaluate(curve);
  }

  if (debug) {
    console.log(`  [calibration] chose curve=${bestCurve.toFixed(3)} error=${bestError.toFixed(4)}`);
  }

  // Rebuild the winner last, so the customer timestamps match the orders kept.
  return found ? buildOrders(products, customers, bestCurve) : [];
}

// ---------------------------------------------------------------------------
// Persistence
// ---------------------------------------------------------------------------

const CHUNK_SIZE = 400;

async function createInChunks<T>(rows: readonly T[], run: (chunk: T[]) => Promise<unknown>) {
  for (let index = 0; index < rows.length; index += CHUNK_SIZE) {
    await run(rows.slice(index, index + CHUNK_SIZE));
  }
}

/**
 * Pulável de propósito.
 *
 * Rodar o seed contra produção para refazer os dados de TREINO não pode
 * reescrever a senha de quem entra no painel. `SEED_SKIP_ADMIN=1` é o que
 * separa as duas coisas.
 */
async function seedAdminUser(): Promise<void> {
  if (process.env.SEED_SKIP_ADMIN === '1') {
    console.log('  Usuário administrador: preservado (SEED_SKIP_ADMIN=1).');
    return;
  }

  const passwordHash = await hash(ADMIN_PASSWORD, 12);
  await prisma.user.upsert({
    where: { email: ADMIN_EMAIL },
    update: { passwordHash, name: ADMIN_NAME, isActive: true },
    create: { email: ADMIN_EMAIL, passwordHash, name: ADMIN_NAME, role: 'OWNER' },
  });
}

async function seedDemoStore(): Promise<{ id: string }> {
  const store = await prisma.store.upsert({
    where: {
      platform_externalId: { platform: 'NUVEMSHOP', externalId: DEMO_EXTERNAL_ID },
    },
    update: {
      name: STORE_NAME,
      domain: STORE_DOMAIN,
      email: 'contato@lojafolharainha.com.br',
      currency: 'BRL',
      country: 'BR',
      timezone: 'America/Sao_Paulo',
      language: 'pt',
      lowStockThreshold: LOW_STOCK_THRESHOLD,
      monthlyRevenueGoal: MONTHLY_REVENUE_GOAL,
      ownerMonthlySalary: OWNER_MONTHLY_SALARY,
      isDemo: true,
      lastSyncedAt: NOW,
    },
    create: {
      platform: 'NUVEMSHOP',
      externalId: DEMO_EXTERNAL_ID,
      name: STORE_NAME,
      domain: STORE_DOMAIN,
      email: 'contato@lojafolharainha.com.br',
      currency: 'BRL',
      country: 'BR',
      timezone: 'America/Sao_Paulo',
      language: 'pt',
      lowStockThreshold: LOW_STOCK_THRESHOLD,
      monthlyRevenueGoal: MONTHLY_REVENUE_GOAL,
      ownerMonthlySalary: OWNER_MONTHLY_SALARY,
      isDemo: true,
      lastSyncedAt: NOW,
    },
  });

  // Belt and braces: nothing below may run against a real store.
  if (store.externalId !== DEMO_EXTERNAL_ID || !store.isDemo) {
    throw new Error('Refusing to seed: resolved store is not the demo store.');
  }

  return { id: store.id };
}

async function wipeDemoData(storeId: string): Promise<void> {
  // Tudo que o seed cria tem que sair aqui, senão rodar duas vezes duplica —
  // e um gasto duplicado muda o resultado do mês, que é justamente o número
  // que a tela existe para responder. Ajustes de pedido saem em cascata com o
  // pedido, e regras de custo apontam para produtos que também vão embora.
  await prisma.costRule.deleteMany({ where: { storeId } });
  await prisma.expense.deleteMany({ where: { storeId } });
  await prisma.capitalMovement.deleteMany({ where: { storeId } });
  // Commissions reference both orders and coupons, so they go first.
  await prisma.commissionEntry.deleteMany({ where: { storeId } });
  // Orders cascade into their items and their coupon links.
  await prisma.order.deleteMany({ where: { storeId } });
  await prisma.customer.deleteMany({ where: { storeId } });
  await prisma.product.deleteMany({ where: { storeId } });
  await prisma.coupon.deleteMany({ where: { storeId } });
  await prisma.partner.deleteMany({ where: { storeId } });
  await prisma.paymentFeeRule.deleteMany({ where: { storeId } });
  await prisma.syncRun.deleteMany({ where: { storeId } });
  await prisma.webhookEvent.deleteMany({ where: { storeId } });
  // The demo store is not really connected to anything.
  await prisma.storeConnection.deleteMany({ where: { storeId } });
}

/**
 * Partners, their coupons, the acquirer fee rules, and the commission ledger.
 *
 * The ledger is written here rather than left to CommissionEngineService so the
 * demo is complete the moment the seed finishes — but it uses the SAME
 * computeCommission() the engine uses, so the numbers cannot drift from what a
 * real recalculation would produce.
 */
async function persistPartnersAndCommissions(
  storeId: string,
  timezoneOffsetHours: number,
  orders: readonly BuiltOrder[],
): Promise<{ partners: number; coupons: number; commissions: number; owed: number }> {
  await prisma.paymentFeeRule.createMany({
    data: DEMO_FEE_RULES.map((rule) => ({
      storeId,
      label: rule.label,
      gateway: null,
      method: rule.method,
      cardBrand: null,
      installmentsMin: rule.installmentsMin,
      installmentsMax: rule.installmentsMax,
      percentFee: rule.percentFee.toFixed(3),
      fixedFee: rule.fixedFee.toFixed(2),
      priority: rule.priority,
      isActive: true,
      notes: 'Estimativa de mercado. Confirme a taxa real com o seu adquirente.',
    })),
  });

  const couponIdByCode = new Map<string, string>();
  const partnerIdByCode = new Map<string, string>();

  for (const partner of DEMO_PARTNERS) {
    const created = await prisma.partner.create({
      data: {
        storeId,
        name: partner.name,
        handle: partner.handle,
        email: partner.email,
        phone: partner.phone,
        isActive: true,
        defaultCommissionPercent: COUPON_COMMISSION_PERCENT.toFixed(2),
        coupons: {
          create: {
            storeId,
            externalId: `demo-coupon-${partner.key}`,
            code: partner.couponCode,
            type: 'PERCENTAGE',
            value: COUPON_DISCOUNT_PERCENT.toFixed(2),
            isValid: true,
            commissionBasis: 'ORDER_NET_REVENUE',
            commissionPercent: COUPON_COMMISSION_PERCENT.toFixed(2),
          },
        },
      },
      include: { coupons: true },
    });

    partnerIdByCode.set(partner.couponCode, created.id);
    couponIdByCode.set(partner.couponCode, created.coupons[0].id);
  }

  // Link each order that used a code, then bill the commission it generated.
  const used = orders.filter((order) => order.couponCode !== null);
  const stored = await prisma.order.findMany({
    where: { storeId, externalId: { in: used.map((order) => order.externalId) } },
    select: { id: true, externalId: true },
  });
  const orderIdByExternalId = new Map(stored.map((row) => [row.externalId, row.id]));

  const couponLinks: Prisma.OrderCouponCreateManyInput[] = [];
  const entries: Prisma.CommissionEntryCreateManyInput[] = [];
  let owedCents = 0;

  for (const order of used) {
    const orderId = orderIdByExternalId.get(order.externalId);
    const code = order.couponCode;
    if (!orderId || !code) continue;

    const couponId = couponIdByCode.get(code);
    const partnerId = partnerIdByCode.get(code);
    if (!couponId || !partnerId) continue;

    couponLinks.push({
      orderId,
      couponId,
      code,
      discountAmount: decimal(order.couponDiscountCents),
    });

    // A cancelled or unpaid order still shows its coupon, but owes nothing.
    if (!order.countsAsRevenue) continue;

    const { basisAmount, amount } = computeCommission({
      basis: 'ORDER_NET_REVENUE',
      ratePercent: COUPON_COMMISSION_PERCENT,
      subtotal: order.subtotalCents / 100,
      discount: order.discountCents / 100,
      couponDiscount: order.couponDiscountCents / 100,
    });

    // Anything older than the previous closed month has already been settled.
    const monthsAgo = monthsBetween(order.placedAt, NOW);
    const status = monthsAgo >= 2 ? 'PAID' : monthsAgo === 1 ? 'APPROVED' : 'PENDING';
    if (status !== 'PAID') owedCents += Math.round(amount * 100);

    entries.push({
      storeId,
      orderId,
      couponId,
      partnerId,
      basis: 'ORDER_NET_REVENUE',
      basisAmount: basisAmount.toFixed(2),
      ratePercent: COUPON_COMMISSION_PERCENT.toFixed(2),
      amount: amount.toFixed(2),
      status,
      period: periodKey(order.placedAt, timezoneOffsetHours),
      paidAt: status === 'PAID' ? endOfMonth(order.placedAt) : null,
    });
  }

  await createInChunks(couponLinks, (chunk) => prisma.orderCoupon.createMany({ data: chunk }));
  await createInChunks(entries, (chunk) => prisma.commissionEntry.createMany({ data: chunk }));

  return {
    partners: DEMO_PARTNERS.length,
    coupons: couponIdByCode.size,
    commissions: entries.length,
    owed: owedCents / 100,
  };
}

/**
 * Sales the owner made off the storefront — Instagram DMs, WhatsApp, in person.
 *
 * They exist in the demo because the whole point of the manual-entry screen is
 * invisible until you see one: the platform's own reports cannot show these, and
 * they still have to move stock, count as revenue and carry their own fees.
 * A couple are marked on-demand (printed for that customer, so the shelf was
 * never touched) and a couple carry an unexpected cost.
 */
async function persistManualSales(
  storeId: string,
  variantIdByExternalId: Map<string, string>,
  products: readonly BuiltProduct[],
): Promise<{ orders: number; onDemand: number; adjustments: number; revenue: number }> {
  const sellable = products
    .filter((product) => product.entry.status === 'ACTIVE')
    .flatMap((product) =>
      product.variants.map((variant) => ({ product, variant })),
    )
    .filter(({ variant }) => variantIdByExternalId.has(variant.externalId));

  if (sellable.length === 0) {
    return { orders: 0, onDemand: 0, adjustments: 0, revenue: 0 };
  }

  const highest = await prisma.order.aggregate({
    where: { storeId },
    _max: { number: true },
  });
  let nextNumber = (highest._max.number ?? 999) + 1;

  const buyers = [
    ['Larissa Prado', 'INSTAGRAM', '(11) 98765-1122'],
    ['Marcos Vinícius Rocha', 'WHATSAPP', '(21) 99881-3344'],
    ['Tainá Oliveira', 'INSTAGRAM', '(31) 98444-2211'],
    ['Renato Duarte', 'IN_PERSON', '(11) 97733-5566'],
    ['Bianca Nogueira', 'INSTAGRAM', '(41) 99622-7788'],
    ['Sérgio Almeida', 'WHATSAPP', '(71) 98511-9900'],
    ['Camila Ferraz', 'INSTAGRAM', '(11) 99400-1234'],
    ['Douglas Menezes', 'IN_PERSON', '(31) 98366-4321'],
    ['Priscila Tavares', 'WHATSAPP', '(21) 97255-8765'],
    ['Anderson Lopes', 'INSTAGRAM', '(51) 99144-6543'],
    ['Juliana Peixoto', 'INSTAGRAM', '(11) 98033-2468'],
    ['Fábio Cardoso', 'WHATSAPP', '(85) 99922-1357'],
  ] as const;

  let created = 0;
  let onDemandCount = 0;
  let adjustmentCount = 0;
  let revenueCents = 0;

  for (const [index, [name, channel, phone]] of buyers.entries()) {
    // Deterministic, like everything else in this file.
    const pickIndex = (index * 37 + 11) % sellable.length;
    const { product, variant } = sellable[pickIndex];
    const variantId = variantIdByExternalId.get(variant.externalId);
    if (!variantId) continue;

    const quantity = (index % 3) + 1;
    const unitCents = variant.priceCents;
    const subtotalCents = unitCents * quantity;
    // Every third sale is produced to order, so the shelf is untouched.
    const isOnDemand = index % 3 === 2;
    const discountCents = index % 4 === 0 ? Math.round(subtotalCents * 0.05) : 0;
    const shippingCents = channel === 'IN_PERSON' ? 0 : 1690;
    const totalCents = subtotalCents - discountCents + shippingCents;
    const placedAt = daysAgo(index * 2 + 1);

    const customer = await prisma.customer.create({
      data: {
        storeId,
        externalId: `manual-customer-${index + 1}`,
        name,
        phone,
        externalCreatedAt: placedAt,
      },
    });

    const paymentMethodKind = index % 2 === 0 ? 'PIX' : 'CREDIT_CARD';

    const order = await prisma.order.create({
      data: {
        storeId,
        externalId: `manual-demo-${index + 1}`,
        number: nextNumber,
        customerId: customer.id,
        contactName: name,
        contactPhone: phone,
        status: 'CLOSED',
        paymentStatus: 'PAID',
        fulfillmentStatus: 'DELIVERED',
        subtotal: decimal(subtotalCents),
        discount: decimal(discountCents),
        shipping: decimal(shippingCents),
        tax: '0.00',
        total: decimal(totalCents),
        currency: 'BRL',
        paymentMethodKind,
        cardBrand: paymentMethodKind === 'CREDIT_CARD' ? 'Visa' : null,
        installments: paymentMethodKind === 'CREDIT_CARD' ? 1 : null,
        source: 'MANUAL',
        channel,
        isOnDemand,
        notes:
          channel === 'IN_PERSON'
            ? 'Venda presencial na feira.'
            : `Pedido fechado pelo ${channel === 'INSTAGRAM' ? 'direct do Instagram' : 'WhatsApp'}.`,
        placedAt,
        paidAt: placedAt,
        closedAt: placedAt,
        items: {
          create: {
            variantId,
            externalProductId: product.externalId,
            externalVariantId: variant.externalId,
            name: product.entry.name,
            variantName: variant.name,
            sku: variant.sku,
            imageUrl: product.entry.imageUrl,
            unitPrice: decimal(unitCents),
            quantity,
            total: decimal(subtotalCents),
          },
        },
      },
    });

    nextNumber += 1;
    created += 1;
    revenueCents += totalCents;
    if (isOnDemand) onDemandCount += 1;

    // A produced-to-order sale never touched the shelf, so stock is left alone.
    if (!isOnDemand) {
      await prisma.productVariant.updateMany({
        // The guard matters: stock can never go negative, and the database
        // would reject the write rather than let it.
        where: { id: variantId, stockManaged: true, stock: { gte: quantity } },
        data: { stock: { decrement: quantity } },
      });
    }

    // Two sales cost more than expected — exactly what adjustments are for.
    if (index === 1 || index === 6) {
      await prisma.orderAdjustment.create({
        data: {
          orderId: order.id,
          productId: variantIdByExternalId.has(variant.externalId)
            ? (await prisma.productVariant.findUnique({
                where: { id: variantId },
                select: { productId: true },
              }))?.productId ?? null
            : null,
          variantId,
          kind: 'EXTRA_COST',
          description:
            index === 1
              ? 'Reimpressão: a estampa saiu descentralizada'
              : 'Frete extra: cliente pediu envio expresso depois de fechado',
          amount: index === 1 ? '18.00' : '24.50',
        },
      });
      adjustmentCount += 1;
    }
  }

  return {
    orders: created,
    onDemand: onDemandCount,
    adjustments: adjustmentCount,
    revenue: revenueCents / 100,
  };
}

/** "YYYY-MM" of a date in the store's timezone — the commission payout bucket. */
function periodKey(date: Date, offsetHours: number): string {
  const shifted = new Date(date.getTime() + offsetHours * HOUR_MS);
  return `${shifted.getUTCFullYear()}-${String(shifted.getUTCMonth() + 1).padStart(2, '0')}`;
}

function monthsBetween(from: Date, to: Date): number {
  return (to.getFullYear() - from.getFullYear()) * 12 + (to.getMonth() - from.getMonth());
}

function endOfMonth(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth() + 1, 5, 12, 0, 0);
}

interface CatalogIds {
  productIdByExternalId: Map<string, string>;
  variantIdByExternalId: Map<string, string>;
}

async function persistCatalog(
  storeId: string,
  products: readonly BuiltProduct[],
): Promise<CatalogIds> {
  const productRows: Prisma.ProductCreateManyInput[] = products.map((product) => ({
    storeId,
    externalId: product.externalId,
    name: product.entry.name,
    description: `${product.entry.tagline} ${CATEGORY_BLURB[product.entry.category]}`,
    handle: slug(product.entry.name),
    status: product.entry.status,
    brand: 'Folha Rainha',
    tags: product.entry.tags,
    categories: [product.entry.category],
    imageUrl: product.entry.imageUrl,
    images: product.entry.images,
    publishedAt: product.publishedAt,
    externalCreatedAt: product.createdAt,
    externalUpdatedAt: product.updatedAt,
    createdAt: product.createdAt,
    updatedAt: product.updatedAt,
  }));

  await createInChunks(productRows, (chunk) => prisma.product.createMany({ data: chunk }));

  const stored = await prisma.product.findMany({
    where: { storeId },
    select: { id: true, externalId: true },
  });
  const productIdByExternalId = new Map(stored.map((row) => [row.externalId, row.id]));

  const variantRows: Prisma.ProductVariantCreateManyInput[] = products.flatMap((product) => {
    const productId = productIdByExternalId.get(product.externalId);
    if (!productId) throw new Error(`Missing inserted product ${product.externalId}`);

    return product.variants.map((variant) => ({
      productId,
      externalId: variant.externalId,
      name: variant.name,
      sku: variant.sku,
      barcode: null,
      price: decimal(variant.priceCents),
      compareAtPrice: variant.compareAtCents === null ? null : decimal(variant.compareAtCents),
      costPrice: decimal(variant.costCents),
      stock: variant.stock,
      stockManaged: true,
      weight: kilos(variant.weightKg),
      position: variant.position,
      attributes: variant.attributes ?? Prisma.DbNull,
      externalCreatedAt: variant.createdAt,
      externalUpdatedAt: variant.updatedAt,
      createdAt: variant.createdAt,
      updatedAt: variant.updatedAt,
    }));
  });

  await createInChunks(variantRows, (chunk) => prisma.productVariant.createMany({ data: chunk }));

  const storedVariants = await prisma.productVariant.findMany({
    where: { product: { storeId } },
    select: { id: true, externalId: true },
  });

  return {
    productIdByExternalId,
    variantIdByExternalId: new Map(storedVariants.map((row) => [row.externalId, row.id])),
  };
}

async function persistCustomers(
  storeId: string,
  customers: readonly BuiltCustomer[],
): Promise<Map<number, string>> {
  const rows: Prisma.CustomerCreateManyInput[] = customers.map((customer) => ({
    storeId,
    externalId: customer.externalId,
    name: customer.name,
    email: customer.email,
    phone: customer.phone,
    document: customer.document,
    note: null,
    acceptsMarketing: customer.acceptsMarketing,
    isActive: true,
    city: customer.location.city,
    state: customer.location.state,
    country: 'BR',
    externalCreatedAt: customer.createdAt,
    externalUpdatedAt: customer.lastOrderAt ?? customer.createdAt,
    createdAt: customer.createdAt,
    updatedAt: customer.lastOrderAt ?? customer.createdAt,
  }));

  await createInChunks(rows, (chunk) => prisma.customer.createMany({ data: chunk }));

  const stored = await prisma.customer.findMany({
    where: { storeId },
    select: { id: true, externalId: true },
  });
  const idByExternalId = new Map(stored.map((row) => [row.externalId, row.id]));

  const byIndex = new Map<number, string>();
  for (const customer of customers) {
    const id = idByExternalId.get(customer.externalId);
    if (!id) throw new Error(`Missing inserted customer ${customer.externalId}`);
    byIndex.set(customer.index, id);
  }
  return byIndex;
}

async function persistOrders(
  storeId: string,
  orders: readonly BuiltOrder[],
  customerIdByIndex: Map<number, string>,
  productIdByExternalId: Map<string, string>,
  variantIdByExternalId: Map<string, string>,
): Promise<number> {
  const orderRows: Prisma.OrderCreateManyInput[] = orders.map((order) => ({
    ...order.row,
    storeId,
    customerId: order.customerIndex === null ? null : customerIdByIndex.get(order.customerIndex),
  }));

  await createInChunks(orderRows, (chunk) => prisma.order.createMany({ data: chunk }));

  const stored = await prisma.order.findMany({
    where: { storeId },
    select: { id: true, externalId: true },
  });
  const orderIdByExternalId = new Map(stored.map((row) => [row.externalId, row.id]));

  const itemRows: Prisma.OrderItemCreateManyInput[] = [];
  for (const order of orders) {
    const orderId = orderIdByExternalId.get(order.externalId);
    if (!orderId) throw new Error(`Missing inserted order ${order.externalId}`);

    for (const item of order.items) {
      itemRows.push({
        ...item,
        orderId,
        productId: productIdByExternalId.get(item.externalProductId ?? '') ?? null,
        variantId: variantIdByExternalId.get(item.externalVariantId ?? '') ?? null,
      });
    }
  }

  await createInChunks(itemRows, (chunk) => prisma.orderItem.createMany({ data: chunk }));
  return itemRows.length;
}

// ---------------------------------------------------------------------------
// Report
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Custos, gastos e capital — o que faz a loja de treino ter TODAS as telas
// ---------------------------------------------------------------------------

/**
 * O catálogo e os pedidos já vinham completos. O que faltava era o outro lado
 * do painel: o custo que não está no `costPrice`, o dinheiro que sai sem passar
 * por venda nenhuma, e o dinheiro do dono que entrou e saiu.
 *
 * Sem isso, três telas ficam vazias na loja de treino — Regras de custo,
 * Despesas e Resultado do mês — e são exatamente as três que explicam por que o
 * faturamento não é o lucro.
 */

/** A meta que a tela de meta compara contra. */
const MONTHLY_REVENUE_GOAL = 40_000;

/**
 * O que o dono se paga. Não é despesa cadastrada: é configuração da loja, e o
 * resultado do mês avisa quando está em zero, porque uma loja que "dá lucro"
 * sem pagar o dono não dá lucro — troca salário por prejuízo escondido.
 */
const OWNER_MONTHLY_SALARY = 3_500;

/**
 * Quantos meses de gasto o treino tem.
 *
 * Sete, e não seis, porque `WINDOW_DAYS = 180` põe pedidos a partir de meados do
 * sétimo mês para trás. Com seis, o mês mais antigo tinha 42 pedidos e ZERO
 * gastos — nem aluguel, nem assinatura, nem imposto — e estava a quatro cliques
 * na seta de "mês anterior". Um mês que vende e não custa nada é um buraco
 * visível no dado.
 */
const EXPENSE_MONTHS = 7;

/** Primeiro dia do mês, N meses atrás, como data pura. */
function monthStartUtc(monthsAgo: number): Date {
  return new Date(Date.UTC(NOW.getFullYear(), NOW.getMonth() - monthsAgo, 1));
}

/** Um dia dentro daquele mês, como data pura. */
function dayInMonthUtc(monthsAgo: number, day: number): Date {
  return new Date(Date.UTC(NOW.getFullYear(), NOW.getMonth() - monthsAgo, day));
}

interface DemoCostRule {
  label: string;
  scope: 'STORE' | 'CATEGORY' | 'PRODUCT' | 'VARIANT';
  categoryName?: Category;
  basis: 'PER_UNIT' | 'PERCENT_OF_PRICE';
  value: number;
  paymentMethods?: readonly string[];
  channels?: readonly string[];
  priority?: number;
  notes: string;
}

/**
 * As regras que o treino traz, escolhidas para cobrir cada eixo do recurso.
 *
 * Nenhuma delas repete um dinheiro que o painel já cobra em outro lugar, e essa
 * é a única regra de composição que importa aqui: a taxa do adquirente já vem
 * das regras de taxa, a comissão de cupom já vem do razão de comissões, e o
 * custo da peça já está no `costPrice`. O que entra aqui é o que ainda não
 * estava em lugar nenhum.
 */
const DEMO_COST_RULES: readonly DemoCostRule[] = [
  {
    label: 'Embalagem',
    scope: 'STORE',
    basis: 'PER_UNIT',
    value: 2.8,
    notes: 'Caixa, papel de seda, lacre e cartão de agradecimento.',
  },
  {
    label: 'Desgaste da prensa',
    scope: 'STORE',
    basis: 'PER_UNIT',
    value: 0.35,
    notes:
      'Só o desgaste da máquina por peça prensada. A conta de luz está em Despesas — cobrar as duas contava a mesma energia duas vezes.',
  },
  {
    label: 'Royalty de arte licenciada',
    scope: 'CATEGORY',
    categoryName: 'Linha Santo Daime',
    basis: 'PERCENT_OF_PRICE',
    value: 4,
    notes:
      'Percentual pago ao artista por peça vendida desta linha. É por venda, e não aparece em Despesas.',
  },
  {
    label: 'Estampa',
    scope: 'CATEGORY',
    categoryName: 'Camisetas Brancas',
    basis: 'PER_UNIT',
    value: 7.5,
    notes: 'Transfer em base clara — uma passada de prensa.',
  },
  {
    label: 'Estampa',
    scope: 'CATEGORY',
    categoryName: 'Camisetas Coloridas',
    basis: 'PER_UNIT',
    value: 9.2,
    notes: 'Base escura pede camada branca antes da arte, e a tinta é mais caro.',
  },
  {
    label: 'Estampa',
    scope: 'CATEGORY',
    categoryName: 'Oversize',
    basis: 'PER_UNIT',
    value: 11,
    notes: 'Arte grande nas costas, duas passadas.',
  },
  {
    label: 'Estampa',
    scope: 'CATEGORY',
    categoryName: 'Linha Santo Daime',
    basis: 'PER_UNIT',
    value: 8.4,
    notes: 'Bordado no peito e transfer nas costas.',
  },
  // Condicionais: existem só em parte das vendas, e é isso que elas ensinam.
  {
    label: 'Antecipação de recebíveis',
    scope: 'STORE',
    basis: 'PERCENT_OF_PRICE',
    value: 2.2,
    paymentMethods: ['CREDIT_CARD'],
    notes: 'O que se paga para não esperar 30 dias. Não é a taxa do adquirente — essa já está nas regras de taxa.',
  },
  {
    label: 'Embalagem para presente',
    scope: 'STORE',
    basis: 'PER_UNIT',
    value: 3.5,
    channels: ['INSTAGRAM', 'WHATSAPP'],
    notes: 'Venda por direct e WhatsApp quase sempre é presente, e vai embalada.',
  },
  {
    label: 'Sacola e etiqueta na feira',
    scope: 'STORE',
    basis: 'PER_UNIT',
    value: 1.9,
    channels: ['IN_PERSON'],
    notes: 'Só na venda presencial: na loja online o item já vai na caixa dos Correios.',
  },
];

/**
 * As regras, mais duas sobreposições que só existem para mostrar o mecanismo:
 * o MESMO nome declarado num nível mais específico substitui o mais amplo.
 */
async function persistCostRules(
  storeId: string,
  products: readonly BuiltProduct[],
  productIdByExternalId: Map<string, string>,
  variantIdByExternalId: Map<string, string>,
): Promise<number> {
  // Desde o começo da janela: uma regra que só valesse de hoje em diante
  // deixaria o histórico inteiro de lucro sem os custos que ele teve.
  const startsOn = new Date(
    Date.UTC(FIRST_DAY.getFullYear(), FIRST_DAY.getMonth(), FIRST_DAY.getDate()),
  );

  const rows: Prisma.CostRuleCreateManyInput[] = DEMO_COST_RULES.map((rule) => ({
    storeId,
    label: rule.label,
    scope: rule.scope,
    categoryName: rule.categoryName ?? null,
    basis: rule.basis,
    value: rule.value.toFixed(3),
    startsOn,
    endsOn: null,
    paymentMethods: (rule.paymentMethods ?? []) as never,
    channels: (rule.channels ?? []) as never,
    priority: rule.priority ?? 0,
    isActive: true,
    notes: rule.notes,
  }));

  // A camiseta branca que leva arte nas duas faces: mesma "Estampa", mas mais
  // caro que a média da categoria, dito no nível do produto.
  const whiteShirt = products.find(
    (product) =>
      product.entry.category === 'Camisetas Brancas' && product.entry.status === 'ACTIVE',
  );
  const whiteShirtId = whiteShirt ? productIdByExternalId.get(whiteShirt.externalId) : undefined;

  if (whiteShirt && whiteShirtId) {
    rows.push({
      storeId,
      label: 'Estampa',
      scope: 'PRODUCT',
      productId: whiteShirtId,
      basis: 'PER_UNIT',
      value: (14).toFixed(3),
      startsOn,
      priority: 0,
      isActive: true,
      notes: 'Arte na frente e nas costas: duas passadas de prensa nesta peça.',
    });

    // E o GG dessa mesma peça, que gasta mais tecido de transfer ainda.
    const gg = whiteShirt.variants.find((variant) => variant.name.includes('GG'));
    const ggId = gg ? variantIdByExternalId.get(gg.externalId) : undefined;

    if (ggId) {
      rows.push({
        storeId,
        label: 'Estampa',
        scope: 'VARIANT',
        variantId: ggId,
        basis: 'PER_UNIT',
        value: (16.5).toFixed(3),
        startsOn,
        priority: 0,
        isActive: true,
        notes: 'O GG leva a arte em escala maior, e o transfer é vendido por metro.',
      });
    }
  }

  await prisma.costRule.createMany({ data: rows });
  return rows.length;
}

interface DemoExpenseTotals {
  expenses: number;
  monthlyExpenseTotal: number;
  capital: number;
  contributed: number;
  withdrawn: number;
}

/** Assinatura ou salário: sai todo mês, e o mês fechado guarda o valor dele. */
const MONTHLY_EXPENSES: readonly {
  description: string;
  category: string;
  amount: number;
}[] = [
  { description: 'Plano da Nuvemshop', category: 'FERRAMENTAS', amount: 89 },
  { description: 'Internet do ateliê', category: 'FERRAMENTAS', amount: 129.9 },
  { description: 'Canva Pro', category: 'FERRAMENTAS', amount: 54.9 },
  { description: 'Contabilidade (Simples Nacional)', category: 'PESSOAS', amount: 289 },
  { description: 'Ajudante meio período', category: 'PESSOAS', amount: 1_200 },
  { description: 'Aluguel do ateliê', category: 'OUTROS', amount: 950 },
  { description: 'Energia elétrica', category: 'INSUMOS', amount: 186.4 },
];

/**
 * O dinheiro que sai sem passar por venda, e o dinheiro do dono.
 *
 * Os gastos que dependem do movimento — imposto, Correios, tráfego — são
 * calculados sobre o faturamento de CADA mês, e não sorteados. Um gasto que não
 * conversa com a venda faz a tela de resultado parecer aleatória, e o operador
 * aprende a não confiar nela.
 */
async function persistExpensesAndCapital(
  storeId: string,
  orders: readonly BuiltOrder[],
  products: readonly BuiltProduct[],
): Promise<DemoExpenseTotals> {
  const rows: Prisma.ExpenseCreateManyInput[] = [];

  // Recorrentes: uma linha por assinatura, aberta no início da janela.
  const recurringStart = monthStartUtc(EXPENSE_MONTHS - 1);
  for (const expense of MONTHLY_EXPENSES) {
    rows.push({
      storeId,
      description: expense.description,
      category: expense.category as never,
      amount: expense.amount.toFixed(2),
      recurrence: 'MONTHLY',
      competenceMonth: null,
      startsOn: recurringStart,
      endsOn: null,
      recognitionMonths: 1,
      paidOn: null,
      source: 'MANUAL',
      notes: null,
    });
  }

  // Faturamento e CMV por mês, para os gastos que acompanham o movimento.
  const costByVariant = new Map<string, number>();
  for (const product of products) {
    for (const variant of product.variants) {
      costByVariant.set(variant.externalId, variant.costCents);
    }
  }

  const revenueByMonth = new Map<
    number,
    { cents: number; orders: number; cogsCents: number }
  >();
  for (const order of orders) {
    if (!order.countsAsRevenue) continue;
    const months =
      (NOW.getFullYear() - order.placedAt.getFullYear()) * 12 +
      (NOW.getMonth() - order.placedAt.getMonth());
    if (months < 0 || months >= EXPENSE_MONTHS) continue;

    let cogs = 0;
    for (const item of order.items) {
      const key = item.externalVariantId;
      if (typeof key !== 'string') continue;
      cogs += (costByVariant.get(key) ?? 0) * (item.quantity ?? 0);
    }

    const current = revenueByMonth.get(months) ?? { cents: 0, orders: 0, cogsCents: 0 };
    revenueByMonth.set(months, {
      cents: current.cents + order.totalCents,
      orders: current.orders + 1,
      cogsCents: current.cogsCents + cogs,
    });
  }

  for (let monthsAgo = EXPENSE_MONTHS - 1; monthsAgo >= 0; monthsAgo -= 1) {
    const month = revenueByMonth.get(monthsAgo) ?? { cents: 0, orders: 0, cogsCents: 0 };
    const competenceMonth = monthStartUtc(monthsAgo);
    const revenue = month.cents / 100;

    // Tráfego pago: cresce com a loja, mas nunca acompanha exatamente.
    rows.push({
      storeId,
      description: 'Tráfego pago (Meta Ads)',
      category: 'MARKETING' as never,
      // 3% a 4,2% do faturamento. Estava em 5,5%–7,5% E havia uma regra de custo
      // de "Marketing" de 8% do preço incidindo por venda: somadas, a loja de
      // treino gastava 14% do faturamento em anúncio, e o mesmo dinheiro
      // aparecia nas duas telas. A regra saiu; este ficou.
      amount: Math.max(380, revenue * (0.03 + rand() * 0.012)).toFixed(2),
      recurrence: 'ONE_OFF',
      competenceMonth,
      recognitionMonths: 1,
      paidOn: dayInMonthUtc(monthsAgo, 28),
      source: 'MANUAL',
      notes: 'Investimento do mês em anúncios.',
    });

    // Correios: cada pedido enviado tem um custo, e ele é do mês do envio.
    if (month.orders > 0) {
      rows.push({
        storeId,
        description: 'Correios e transportadora',
        category: 'FRETE_ENVIO' as never,
        // O que a loja PERDE no frete, não o frete inteiro: o valor cobrado do
        // cliente já entra no pedido, então lançar R$ 18,50 por envio por fora
        // descontava duas vezes o mesmo transporte. Sobra a diferença entre o
        // que foi cobrado e o que os Correios levaram.
        amount: (month.orders * (3.2 + rand() * 1.8)).toFixed(2),
        recurrence: 'ONE_OFF',
        competenceMonth,
        recognitionMonths: 1,
        paidOn: dayInMonthUtc(monthsAgo, 25),
        source: 'MANUAL',
        notes: `Postagens do mês (${month.orders} pedidos).`,
      });
    }

    // DAS do Simples: 6% do faturamento, pago no dia 20 do mês SEGUINTE. O do
    // mês passado ainda não saiu — é o que a tela chama de "a pagar".
    if (revenue > 0) {
      rows.push({
        storeId,
        description: 'DAS — Simples Nacional',
        category: 'IMPOSTOS' as never,
        amount: (revenue * 0.06).toFixed(2),
        recurrence: 'ONE_OFF',
        competenceMonth,
        recognitionMonths: 1,
        paidOn: monthsAgo <= 1 ? null : dayInMonthUtc(monthsAgo - 1, 20),
        source: 'MANUAL',
        notes: 'Vence no dia 20 do mês seguinte.',
      });
    }

    // Compra de mercadoria: caixa agora, CMV quando a peça vende. Não entra no
    // resultado do mês por isso, e a tela precisa de um caso assim para
    // explicar a diferença.
    //
    // Dimensionada pelo CMV DAQUELE mês, e não sorteada. Antes eram três compras
    // bimestrais de ~R$ 3,5 mil contra um CMV de R$ 62 mil no período: uma razão
    // de 5,4x que nenhum balanço fecha, e o dono que somasse as duas telas via
    // que a mercadoria vendida nunca tinha sido comprada.
    const monthCogs = month.cogsCents / 100;
    if (monthCogs > 0) {
      rows.push({
        storeId,
        description: 'Compra de camisetas lisas e insumos',
        category: 'COMPRA_MERCADORIA' as never,
        amount: (monthCogs * (0.92 + rand() * 0.3)).toFixed(2),
        recurrence: 'ONE_OFF',
        competenceMonth,
        recognitionMonths: 1,
        paidOn: dayInMonthUtc(monthsAgo, 8),
        source: 'MANUAL',
        notes: 'Vira CMV conforme as peças saem, não no mês da compra.',
      });
      rows.push({
        storeId,
        description: 'Frete da compra de tecido',
        category: 'FRETE_COMPRA' as never,
        amount: (monthCogs * 0.035).toFixed(2),
        recurrence: 'ONE_OFF',
        competenceMonth,
        recognitionMonths: 1,
        paidOn: dayInMonthUtc(monthsAgo, 9),
        source: 'MANUAL',
        notes: 'Frete para RECEBER a mercadoria: é custo da peça.',
      });
    }
  }

  // Um gasto que se espalha: o ensaio serve a coleção inteira, então jogar tudo
  // num mês faria aquele mês parecer um desastre e os cinco seguintes,
  // lucrativos demais.
  rows.push({
    storeId,
    description: 'Ensaio fotográfico da coleção',
    category: 'MARKETING' as never,
    amount: (1_800).toFixed(2),
    recurrence: 'ONE_OFF',
    competenceMonth: monthStartUtc(4),
    recognitionMonths: 6,
    paidOn: dayInMonthUtc(4, 12),
    source: 'MANUAL',
    notes: 'Reconhecido em 6 meses: as fotos servem a coleção toda.',
  });

  rows.push({
    storeId,
    description: 'Manutenção da prensa térmica',
    category: 'EQUIPAMENTO' as never,
    amount: (480).toFixed(2),
    recurrence: 'ONE_OFF',
    competenceMonth: monthStartUtc(2),
    recognitionMonths: 1,
    paidOn: dayInMonthUtc(2, 17),
    source: 'MANUAL',
    notes: null,
  });

  // Parcelado: 12x, seis já pagas e seis à frente. É o que transforma
  // "faltam 6 de 12" num COUNT em vez de numa conta de cabeça.
  const installmentGroup = 'demo-prensa-40x50';
  for (let index = 1; index <= 12; index += 1) {
    const monthsAgo = EXPENSE_MONTHS - index;
    rows.push({
      storeId,
      description: 'Prensa térmica 40x50',
      category: 'EQUIPAMENTO' as never,
      amount: (291.58).toFixed(2),
      recurrence: 'ONE_OFF',
      competenceMonth: monthStartUtc(monthsAgo),
      recognitionMonths: 1,
      paidOn: monthsAgo >= 1 ? dayInMonthUtc(monthsAgo, 10) : null,
      installmentGroup,
      installmentIndex: index,
      installmentCount: 12,
      source: 'MANUAL',
      notes: index === 1 ? 'Comprada em 12x sem juros.' : null,
    });
  }

  await createInChunks(rows, (chunk) => prisma.expense.createMany({ data: chunk }));

  // Capital: o dinheiro do dono entrando e saindo. Sem isso a tela não
  // consegue responder quanto dele ainda está parado em mercadoria.
  const capital: Prisma.CapitalMovementCreateManyInput[] = [
    {
      storeId,
      direction: 'CONTRIBUTION',
      // Dimensionado para cobrir o estoque inicial e a prensa. Com R$ 8 mil o
      // dono teria posto menos do que a loja tem parado na prateleira, e a tela
      // de capital ficava com uma identidade que não fecha.
      amount: (55_000).toFixed(2),
      occurredOn: monthStartUtc(EXPENSE_MONTHS - 1),
      notes: 'Capital inicial: primeira compra de tecido e a prensa.',
    },
    {
      storeId,
      direction: 'CONTRIBUTION',
      amount: (3_000).toFixed(2),
      occurredOn: dayInMonthUtc(3, 6),
      notes: 'Aporte para dobrar o estoque antes da alta.',
    },
    {
      storeId,
      direction: 'WITHDRAWAL',
      amount: (1_500).toFixed(2),
      occurredOn: dayInMonthUtc(3, 28),
      notes: 'Retirada do sócio.',
    },
    {
      storeId,
      direction: 'WITHDRAWAL',
      amount: (2_200).toFixed(2),
      occurredOn: dayInMonthUtc(1, 27),
      notes: 'Retirada do sócio.',
    },
  ];

  await prisma.capitalMovement.createMany({ data: capital });

  return {
    expenses: rows.length,
    monthlyExpenseTotal: MONTHLY_EXPENSES.reduce((sum, item) => sum + item.amount, 0),
    capital: capital.length,
    contributed: 58_000,
    withdrawn: 3_700,
  };
}

/** Custos que só apareceram depois da venda, espalhados pelos pedidos da loja. */
const DEMO_ADJUSTMENTS: readonly { kind: string; description: string; amount: number }[] = [
  { kind: 'EXTRA_COST', description: 'Reenvio por extravio dos Correios', amount: 34.9 },
  { kind: 'EXTRA_COST', description: 'Peça refeita: estampa saiu torta', amount: 28 },
  { kind: 'EXTRA_FEE', description: 'Taxa extra do gateway por chargeback', amount: 12.5 },
  { kind: 'EXTRA_DISCOUNT', description: 'Abatimento por atraso na entrega', amount: 20 },
  { kind: 'EXTRA_INCOME', description: 'Indenização dos Correios pelo extravio', amount: 34.9 },
  { kind: 'EXTRA_COST', description: 'Embalagem reforçada para caneca', amount: 6.4 },
];

/**
 * Um punhado de ajustes em pedidos reais da loja.
 *
 * As vendas manuais já vinham com os seus. Estes existem porque o custo
 * imprevisto acontece mais na loja online — e porque o operador precisa ver que
 * o lucro de um pedido pode mudar depois que ele fechou.
 */
async function persistOrderAdjustments(storeId: string): Promise<number> {
  const orders = await prisma.order.findMany({
    where: { storeId, source: 'PLATFORM', status: { not: 'CANCELLED' } },
    select: { id: true },
    orderBy: { placedAt: 'desc' },
    take: 90,
  });

  const rows: Prisma.OrderAdjustmentCreateManyInput[] = [];
  for (let index = 0; index < orders.length; index += 6) {
    const order = orders[index];
    const adjustment = DEMO_ADJUSTMENTS[(index / 6) % DEMO_ADJUSTMENTS.length];
    if (!order || !adjustment) continue;

    rows.push({
      orderId: order.id,
      kind: adjustment.kind as never,
      description: adjustment.description,
      amount: adjustment.amount.toFixed(2),
    });
  }

  await prisma.orderAdjustment.createMany({ data: rows });
  return rows.length;
}

function report(
  products: readonly BuiltProduct[],
  customers: readonly BuiltCustomer[],
  orders: readonly BuiltOrder[],
  itemCount: number,
  affiliate: { partners: number; coupons: number; commissions: number; owed: number },
  manual: { orders: number; onDemand: number; adjustments: number; revenue: number },
  training: {
    costRules: number;
    expenses: number;
    monthlyExpenseTotal: number;
    capital: number;
    contributed: number;
    withdrawn: number;
    adjustments: number;
  },
): void {
  const variants = products.flatMap((product) => product.variants);
  const revenueOrders = orders.filter((order) => order.countsAsRevenue);
  const revenueCents = revenueOrders.reduce((acc, order) => acc + order.totalCents, 0);

  const last30 = sumTotals(revenueOrdersBetween(orders, 30, 0));
  const previous30 = sumTotals(revenueOrdersBetween(orders, 60, 30));
  const growth = previous30 === 0 ? 0 : ((last30 - previous30) / previous30) * 100;

  const buyers = new Set(
    orders.map((order) => order.customerIndex).filter((index): index is number => index !== null),
  );
  const repeatOrders = orders.filter((order) => order.isRepeatPurchase).length;
  const guestOrders = orders.filter((order) => order.customerIndex === null).length;

  const outOfStock = variants.filter((variant) => variant.stock === 0).length;
  const lowStock = variants.filter(
    (variant) => variant.stock > 0 && variant.stock <= LOW_STOCK_THRESHOLD,
  ).length;

  const byStatus = (status: string): number =>
    products.filter((product) => product.entry.status === status).length;

  const percent = (part: number, whole: number): string =>
    `${((part / whole) * 100).toFixed(1)}%`;

  const line = (label: string, value: string): void => {
    console.log(`  ${label.padEnd(32, ' ')} ${value}`);
  };

  console.log('');
  console.log('  Loja Folha Rainha — dados de demonstração');
  console.log('  ' + '-'.repeat(58));
  line(
    'Produtos',
    `${products.length} (${byStatus('ACTIVE')} ativos, ${byStatus('DRAFT')} rascunhos, ${byStatus('ARCHIVED')} arquivados)`,
  );
  line('Variantes', `${variants.length} (${outOfStock} esgotadas, ${lowStock} com estoque baixo)`);
  line('Clientes', `${customers.length} (${buyers.size} com pelo menos um pedido)`);
  line('Pedidos', `${orders.length} em ${WINDOW_DAYS} dias`);
  line('Itens de pedido', `${itemCount}`);
  console.log('  ' + '-'.repeat(58));
  line(
    'Pedidos válidos (receita)',
    `${revenueOrders.length} (${percent(revenueOrders.length, orders.length)})`,
  );
  line('Faturamento total', brl.format(revenueCents / 100));
  line('Ticket médio', brl.format(revenueCents / Math.max(revenueOrders.length, 1) / 100));
  line('Últimos 30 dias', brl.format(last30 / 100));
  line('30 dias anteriores', brl.format(previous30 / 100));
  line('Crescimento', `${growth >= 0 ? '+' : ''}${growth.toFixed(1)}%`);
  const couponOrders = orders.filter((order) => order.couponCode !== null);
  const couponDiscountCents = couponOrders.reduce((acc, o) => acc + o.couponDiscountCents, 0);
  console.log('  ' + '-'.repeat(58));
  line('Parceiros / cupons', `${affiliate.partners} parceiros, ${affiliate.coupons} cupons`);
  line(
    'Pedidos com cupom',
    `${couponOrders.length} (${percent(couponOrders.length, orders.length)})`,
  );
  line('Desconto dado em cupons', brl.format(couponDiscountCents / 100));
  line('Comissões lançadas', `${affiliate.commissions}`);
  line('Comissão a pagar', brl.format(affiliate.owed));
  line('Regras de taxa', `${DEMO_FEE_RULES.length} (estimativas, confirmar com o adquirente)`);
  console.log('  ' + '-'.repeat(58));
  line('Lançamentos manuais', `${manual.orders} (${manual.onDemand} sob demanda)`);
  line('Faturamento fora do site', brl.format(manual.revenue));
  line('Ajustes de custo lançados', `${manual.adjustments}`);
  console.log('  ' + '-'.repeat(58));
  line(
    'Pedidos de clientes recorrentes',
    `${repeatOrders} (${percent(repeatOrders, orders.length)})`,
  );
  line('Pedidos sem cadastro', `${guestOrders} (${percent(guestOrders, orders.length)})`);
  console.log('  ' + '-'.repeat(58));
  line('Regras de custo', `${training.costRules}`);
  line(
    'Gastos lançados',
    `${training.expenses} (${brl.format(training.monthlyExpenseTotal)}/mês recorrente)`,
  );
  line('Salário do dono', brl.format(OWNER_MONTHLY_SALARY));
  line(
    'Capital',
    `${training.capital} movimentos — ${brl.format(training.contributed)} aportados, ${brl.format(training.withdrawn)} retirados`,
  );
  line('Ajustes em pedidos da loja', `${training.adjustments}`);
  console.log('  ' + '-'.repeat(58));
  // Com o admin preservado, imprimir a senha padrão seria uma linha errada
  // num relatório que existe justamente para ser conferido.
  if (process.env.SEED_SKIP_ADMIN === '1') {
    line('Login', 'preservado (SEED_SKIP_ADMIN=1)');
  } else {
    line('Login', ADMIN_EMAIL);
    line('Senha', ADMIN_PASSWORD);
  }
  console.log('');
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

async function main(): Promise<void> {
  const startedAt = Date.now();

  await seedAdminUser();
  const store = await seedDemoStore();
  await wipeDemoData(store.id);

  const products = buildCatalog();
  const customers = buildCustomers();
  const orders = buildCalibratedOrders(products, customers);

  // Depois dos pedidos, e não antes: o estoque de cada variação é a cobertura da
  // demanda dela, então ele não pode ser sorteado enquanto a demanda não existe.
  allocateStockFromDemand(
    products.flatMap((product) => product.variants),
    orders,
  );

  const { productIdByExternalId, variantIdByExternalId } = await persistCatalog(
    store.id,
    products,
  );
  const customerIdByIndex = await persistCustomers(store.id, customers);
  const itemCount = await persistOrders(
    store.id,
    orders,
    customerIdByIndex,
    productIdByExternalId,
    variantIdByExternalId,
  );
  const affiliate = await persistPartnersAndCommissions(store.id, -3, orders);
  const manual = await persistManualSales(store.id, variantIdByExternalId, products);

  const costRules = await persistCostRules(
    store.id,
    products,
    productIdByExternalId,
    variantIdByExternalId,
  );
  const spend = await persistExpensesAndCapital(store.id, orders, products);
  const adjustments = await persistOrderAdjustments(store.id);

  report(products, customers, orders, itemCount, affiliate, manual, {
    costRules,
    ...spend,
    adjustments,
  });
  console.log(`  Concluído em ${((Date.now() - startedAt) / 1000).toFixed(1)}s`);
  console.log('');
}

main()
  .then(async () => {
    await prisma.$disconnect();
  })
  .catch(async (error: unknown) => {
    console.error('Seed failed:', error);
    await prisma.$disconnect();
    process.exit(1);
  });
