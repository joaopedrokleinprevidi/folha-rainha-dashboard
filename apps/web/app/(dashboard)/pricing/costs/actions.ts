'use server';

import { revalidatePath } from 'next/cache';

import { ApiRequestError, apiFetch } from '@/lib/api';
import type {
  CostRuleBasis,
  OrderChannel,
  PaymentMethodKind,
  PriceSheet,
} from '@/types/api';

/**
 * Bulk cost entry.
 *
 * Cost is OUR data — no storefront models it the way the profit engine needs —
 * so it is written locally and never pushed back to the platform. That holds for
 * both shapes below: `costPrice` on the variant and the named cost rules.
 */

export interface CostEdit {
  variantId: string;
  /** Null clears the cost, which puts the variant back on the work list. */
  costPrice: number | null;
}

export interface SaveCostsResult {
  ok: boolean;
  message: string;
  updated: number;
}

/** Mirrors `MAX_COST_UPDATES` in the API's pricing schemas. */
const MAX_COST_UPDATES = 200;

const GENERIC_ERROR = 'Não foi possível salvar os custos. Tente novamente.';

export async function saveCosts(items: CostEdit[]): Promise<SaveCostsResult> {
  if (items.length === 0) {
    return { ok: false, message: 'Nenhuma alteração para salvar.', updated: 0 };
  }

  for (const item of items) {
    if (!item.variantId.trim()) {
      return { ok: false, message: 'Variação inválida na lista de alterações.', updated: 0 };
    }
    if (item.costPrice === null) continue;
    if (!Number.isFinite(item.costPrice) || item.costPrice < 0) {
      return {
        ok: false,
        message: 'Há um custo inválido na lista. Corrija os valores destacados.',
        updated: 0,
      };
    }
  }

  let updated = 0;

  // Uma página de 25 produtos pode passar de 200 variações, e o modal de lote
  // preenche a página inteira de uma vez. Recusar o lote todo por causa do
  // limite do PATCH jogaria fora uma sessão inteira de digitação, então ele é
  // fatiado. Cada fatia é uma transação no servidor; se uma falhar, as
  // anteriores continuam salvas e a mensagem diz quantas foram — repetir o
  // salvamento é seguro, porque escrever custo é idempotente por variação.
  for (const chunk of chunked(items, MAX_COST_UPDATES)) {
    try {
      const response = await apiFetch<{ updated: number }>('/pricing/costs', {
        method: 'PATCH',
        body: { items: chunk },
      });
      updated += response.updated;
    } catch (error) {
      if (isFrameworkControlFlow(error)) throw error;
      revalidateCosts();

      const saved =
        updated > 0
          ? `${updated} ${updated === 1 ? 'custo foi salvo' : 'custos foram salvos'} antes do erro: `
          : '';

      return { ok: false, message: saved + describeError(error), updated };
    }
  }

  revalidateCosts();

  return { ok: true, message: 'Custos salvos.', updated };
}

// --- Cost rules in bulk ----------------------------------------------------

export interface BulkCostRuleInput {
  /** Também a chave de agrupamento: mesmo nome substitui, nomes diferentes somam. */
  label: string;
  basis: CostRuleBasis;
  value: number;
  /** `PRODUCT` cria uma regra por produto marcado; `CATEGORY`, uma só. */
  scope: 'PRODUCT' | 'CATEGORY';
  productIds?: string[];
  categoryName?: string;
  paymentMethods?: PaymentMethodKind[];
  channels?: OrderChannel[];
  notes?: string;
}

export interface BulkCostRuleResult {
  ok: boolean;
  message: string;
  created: number;
}

interface RuleTarget {
  scope: 'PRODUCT' | 'CATEGORY';
  productId?: string;
  categoryName?: string;
}

/** Um componente de custo aplicado a muitos produtos, sem sair da fila. */
export async function createCostRulesInBulk(
  input: BulkCostRuleInput,
): Promise<BulkCostRuleResult> {
  const label = input.label.trim();
  if (!label) {
    return { ok: false, message: 'Dê um nome ao componente de custo.', created: 0 };
  }
  if (!Number.isFinite(input.value) || input.value < 0) {
    return { ok: false, message: 'Informe um valor válido.', created: 0 };
  }
  if (input.basis === 'PERCENT_OF_PRICE' && input.value > 100) {
    return { ok: false, message: 'Uma porcentagem do preço não passa de 100%.', created: 0 };
  }

  const targets = resolveTargets(input);
  if (targets.length === 0) {
    return {
      ok: false,
      message: 'Escolha ao menos um produto, ou uma categoria.',
      created: 0,
    };
  }

  let created = 0;
  const failures: string[] = [];

  // Sequencial de propósito: são no máximo 25 chamadas, e o operador precisa
  // saber quantas entraram quando uma falha no meio.
  for (const target of targets) {
    try {
      await apiFetch('/pricing/cost-rules', {
        method: 'POST',
        body: {
          label,
          basis: input.basis,
          value: input.value,
          paymentMethods: input.paymentMethods ?? [],
          channels: input.channels ?? [],
          notes: input.notes?.trim() || undefined,
          ...target,
        },
      });
      created += 1;
    } catch (error) {
      if (isFrameworkControlFlow(error)) throw error;
      failures.push(describeRuleError(error));
    }
  }

  revalidateCosts();
  revalidatePath('/pricing/cost-rules');

  if (created === 0) {
    return { ok: false, message: failures[0] ?? 'Não foi possível criar as regras.', created: 0 };
  }

  const noun = created === 1 ? 'regra criada' : 'regras criadas';

  if (failures.length === 0) {
    return {
      ok: true,
      message: `${created} ${noun}. Toda venda passa a carregar "${label}".`,
      created,
    };
  }

  return {
    ok: false,
    message: `${created} ${noun}, ${failures.length} não. Primeiro erro: ${failures[0]}`,
    created,
  };
}

// --- Ficha de preço --------------------------------------------------------

export interface PriceSheetRequest {
  variantId: string;
  targetMargin: number;
  commissionPercent: number;
  channel?: OrderChannel;
  /** Desconto no Pix, em pontos percentuais. */
  pixDiscountPercent: number;
}

export type PriceSheetResult =
  | { ok: true; sheet: PriceSheet }
  | { ok: false; message: string };

/**
 * Um "e se", não uma escrita.
 *
 * A conta toda mora no servidor de propósito. Repetir a fórmula do preço
 * sugerido no cliente daria uma tela mais reativa e dois números que uma hora
 * discordam — e o número que discorda de uma tela de preço vira decisão errada.
 */
export async function loadPriceSheet(input: PriceSheetRequest): Promise<PriceSheetResult> {
  const params = new URLSearchParams({
    variantId: input.variantId,
    targetMargin: String(input.targetMargin),
    commissionPercent: String(input.commissionPercent),
  });

  if (input.channel) params.set('channel', input.channel);
  if (input.pixDiscountPercent > 0) {
    params.set('discounts', `PIX:${input.pixDiscountPercent}`);
  }

  try {
    const sheet = await apiFetch<PriceSheet>(`/pricing/price-sheet?${params.toString()}`);
    return { ok: true, sheet };
  } catch (error) {
    if (isFrameworkControlFlow(error)) throw error;
    return {
      ok: false,
      message:
        error instanceof ApiRequestError
          ? (error.body?.message ?? 'Não foi possível montar a ficha de preço.')
          : 'Não foi possível montar a ficha de preço.',
    };
  }
}

// --- Helpers ---------------------------------------------------------------

function resolveTargets(input: BulkCostRuleInput): RuleTarget[] {
  if (input.scope === 'CATEGORY') {
    const categoryName = input.categoryName?.trim();
    return categoryName ? [{ scope: 'CATEGORY', categoryName }] : [];
  }

  return [...new Set(input.productIds ?? [])]
    .filter((productId) => productId.trim() !== '')
    .map((productId) => ({ scope: 'PRODUCT' as const, productId }));
}

function chunked<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    out.push(items.slice(index, index + size));
  }
  return out;
}

/** Um custo mudou: o lucro, o CMV e o valor do que está parado mudaram. */
function revalidateCosts(): void {
  for (const path of [
    '/pricing/costs',
    '/pricing',
    '/finance',
    '/dashboard',
    // Margins are printed on the product screens too, and dead stock values
    // what is sitting on the shelf by cost.
    '/products',
    '/dead-stock',
    '/restock',
  ]) {
    revalidatePath(path);
  }
}

/**
 * `redirect()` and `notFound()` signal by throwing. Swallowing those in a catch
 * would silently break the 401 handling inside `apiFetch`.
 */
function isFrameworkControlFlow(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'digest' in error &&
    typeof (error as { digest?: unknown }).digest === 'string' &&
    /^(NEXT_REDIRECT|NEXT_NOT_FOUND|NEXT_HTTP_ERROR_FALLBACK)/.test(
      (error as { digest: string }).digest,
    )
  );
}

/** The API's own message beats a generic one — it names the offending row. */
function describeError(error: unknown): string {
  if (error instanceof ApiRequestError) {
    return error.body?.details?.[0]?.message ?? error.body?.message ?? GENERIC_ERROR;
  }
  return GENERIC_ERROR;
}

function describeRuleError(error: unknown): string {
  if (error instanceof ApiRequestError) {
    return (
      error.body?.details?.[0]?.message ??
      error.body?.message ??
      'Não foi possível criar a regra.'
    );
  }
  return 'Não foi possível criar a regra.';
}
