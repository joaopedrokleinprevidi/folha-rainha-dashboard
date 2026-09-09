import type { CostRule } from './cost-rules';
import { PAYMENT_METHOD_KINDS, round2, type FeeRule, type PaymentMethodKind } from './profit';
import type { PriceComposition } from './suggested-price';

/**
 * Como a ficha de preço é montada, antes de qualquer conta.
 *
 * `suggested-price.ts` responde "qual é o preço"; este arquivo responde as três
 * perguntas que vêm antes dela: QUAIS cenários mostrar, o que compõe o custo de
 * uma peça, e o que a URL estava pedindo. São decisões, não formatação — e é por
 * isso que moram aqui e não dentro do serviço HTTP.
 */

export interface SheetScenarioShape {
  key: string;
  label: string;
  paymentMethod: PaymentMethodKind;
  installments: number | null;
}

/**
 * Os cenários que a ficha mostra mesmo sem regra de taxa cadastrada.
 *
 * Pix e cartão aparecem sempre porque são a decisão: é entre esses dois que a
 * mesma etiqueta deixa sobras diferentes. Uma ficha que só mostra o método já
 * cadastrado responde menos justamente na loja que ainda não cadastrou nada.
 */
export const ALWAYS_ON_SHEET: readonly PaymentMethodKind[] = ['PIX', 'CREDIT_CARD'];

/** Teto de cenários na ficha: mais que isso é uma tabela, não uma decisão. */
export const MAX_SHEET_SCENARIOS = 8;

export const PAYMENT_METHOD_SHEET_LABELS: Record<PaymentMethodKind, string> = {
  PIX: 'Pix',
  CREDIT_CARD: 'Cartão à vista',
  DEBIT_CARD: 'Cartão de débito',
  BOLETO: 'Boleto',
  WALLET: 'Carteira digital',
  BANK_TRANSFER: 'Transferência',
  CASH: 'Dinheiro',
  OTHER: 'Outro',
};

/**
 * Os cenários da ficha, tirados das regras de taxa que a loja realmente tem.
 *
 * Cartão parcelado só entra quando existe uma regra que distingue parcelamento:
 * inventar "em 6x" sem regra mostraria a taxa do à vista, que é exatamente a
 * conta errada que a loja já faz de cabeça.
 */
export function sheetScenarios(rules: readonly FeeRule[]): SheetScenarioShape[] {
  const active = rules.filter((rule) => rule.isActive);
  const shapes: SheetScenarioShape[] = [];
  const seen = new Set<string>();

  function push(shape: SheetScenarioShape): void {
    if (seen.has(shape.key)) return;
    seen.add(shape.key);
    shapes.push(shape);
  }

  for (const method of ALWAYS_ON_SHEET) {
    push({
      key: method,
      label: PAYMENT_METHOD_SHEET_LABELS[method],
      // 1 parcela, e não "desconhecido": é o que faz `resolveFeeRule` casar com
      // a regra do à vista em vez de cair na regra larga do cartão.
      installments: method === 'CREDIT_CARD' ? 1 : null,
      paymentMethod: method,
    });
  }

  // Uma faixa como 2–6 parcelas vira um cenário na MENOR parcela da faixa: é a
  // primeira em que a taxa muda, então é a que o operador precisa ver.
  const bands = [
    ...new Set(
      active
        .filter((rule) => rule.method === 'CREDIT_CARD' && (rule.installmentsMin ?? 1) > 1)
        .map((rule) => rule.installmentsMin as number),
    ),
  ].sort((a, b) => a - b);

  for (const installments of bands) {
    push({
      key: `CREDIT_CARD_${installments}X`,
      label: `Cartão em ${installments}x`,
      installments,
      paymentMethod: 'CREDIT_CARD',
    });
  }

  for (const method of PAYMENT_METHOD_KINDS) {
    if (!active.some((rule) => rule.method === method)) continue;
    push({
      key: method,
      label: PAYMENT_METHOD_SHEET_LABELS[method],
      installments: null,
      paymentMethod: method,
    });
  }

  return shapes.slice(0, MAX_SHEET_SCENARIOS);
}

/**
 * O custo da peça e as regras, separados em três.
 *
 * A separação não é cosmética. O percentual incide sobre o preço, que é a
 * incógnita, e é ele que torna a conta do preço sugerido circular. E o custo da
 * peça fica apartado das regras porque ele pode ser DESCONHECIDO: somá-lo como
 * zero dentro de um total fazia a ficha responder com a maior tranquilidade
 * sobre uma peça cujo custo ninguém tinha cadastrado.
 */
export function toComposition(
  costPrice: number | null,
  rules: readonly CostRule[],
): PriceComposition {
  const fixed = rules
    .filter((rule) => rule.basis === 'PER_UNIT')
    .reduce((sum, rule) => sum + rule.value, 0);

  const percent = rules
    .filter((rule) => rule.basis === 'PERCENT_OF_PRICE')
    .reduce((sum, rule) => sum + rule.value, 0);

  return {
    unitCost: costPrice === null ? null : round2(costPrice),
    fixedRules: round2(fixed),
    percentCost: round2(percent),
  };
}

/**
 * "PIX:5,BOLETO:3" para um mapa de descontos por meio de pagamento.
 *
 * Um desconto de Pix é política da loja e não existe em nenhuma tabela.
 * Modelá-lo agora seria inventar um cadastro para responder um "e se", então ele
 * entra como parâmetro do cálculo, do mesmo jeito que a margem alvo.
 *
 * Os pares se separam por vírgula ou ponto e vírgula, e o decimal é PONTO — a
 * vírgula já está ocupada separando pares, e não é possível ter as duas coisas.
 *
 * Entrada malformada é descartada em silêncio de propósito: derrubar a ficha
 * inteira porque alguém digitou "PIX:" numa URL troca uma resposta útil por um
 * erro que não ajuda ninguém.
 */
export function parseDiscounts(raw: string | undefined): Map<PaymentMethodKind, number> {
  const map = new Map<PaymentMethodKind, number>();
  if (!raw) return map;

  for (const part of raw.split(/[;,]/)) {
    const [method, value] = part.split(':');
    const key = method?.trim().toUpperCase() as PaymentMethodKind | undefined;
    if (!key || !PAYMENT_METHOD_KINDS.includes(key)) continue;

    const percent = Number(value?.trim());
    // 100% ou mais deixaria o recebido em zero, e aí não existe margem para
    // medir nem preço para sugerir.
    if (!Number.isFinite(percent) || percent < 0 || percent >= 100) continue;

    map.set(key, round2(percent));
  }

  return map;
}
