import { round2 } from './profit';

/**
 * Quanto cobrar, e o que sobra do que se cobra.
 *
 * O resto do módulo de precificação responde "quanto eu lucrei". Este arquivo
 * responde a outra pergunta, que é a que se faz ANTES de vender: dado o que a
 * peça custa, o que quero de margem e como o cliente vai pagar, qual é o preço.
 *
 * A conta parece simples e tem duas armadilhas.
 *
 * 1. MARKUP NÃO É MARGEM. `preço = custo × (1 + margem)` é o que quase todo
 *    mundo faz e está errado: com R$ 40 de custo e "60%", devolve R$ 64, e a
 *    margem real é 37,5%. Margem se mede sobre a VENDA, não sobre o custo.
 *
 * 2. A CONTA É CIRCULAR. A taxa do adquirente e um custo percentual (marketing,
 *    royalty) incidem sobre o preço — que é justamente a incógnita. Resolver por
 *    tentativa dá um número quase certo; resolver a álgebra dá o certo:
 *
 *      recebido = (custo fixo + taxa fixa) ÷ (1 − taxa% − comissão% − custo% − margem)
 *      preço    = recebido ÷ (1 − desconto%)
 *
 * O desconto entra por último de propósito: ele sai do que o cliente paga, então
 * a loja nunca chega a receber esse valor, e a taxa incide sobre o que entrou —
 * não sobre a etiqueta.
 */

export interface PriceComposition {
  /**
   * O custo da peça pronta, cadastrado na fila de custos.
   *
   * Null NÃO é zero. Zero é "esta peça sai de graça"; null é "eu não sei o que
   * ela custa", e a diferença entre os dois é a diferença entre uma tela que
   * responde e uma tela que inventa. Somar as regras por cima de um null e
   * responder assim mesmo era o que fazia a ficha sugerir R$ 7,18 e 95,9% de
   * margem para uma peça de R$ 89,90 sem custo — três linhas abaixo do próprio
   * aviso dizendo que sem custo não existe preço a sugerir.
   */
  unitCost: number | null;
  /** Regras PER_UNIT que incidem nesta venda, somadas. Reais por peça. */
  fixedRules: number;
  /** Custos que são percentual do preço — marketing, royalty. Em pontos (8 = 8%). */
  percentCost: number;
}

/** O total fixo por peça: o custo dela mais as regras que incidem. */
export function fixedCostOf(composition: PriceComposition): number {
  return round2((composition.unitCost ?? 0) + composition.fixedRules);
}

/**
 * Como a venda acontece. É o "e se" da tela: no Pix, no cartão em 3x, com
 * cupom — cada um deixa uma sobra diferente da mesma etiqueta.
 */
export interface PriceScenario {
  label: string;
  /** Desconto dado no checkout, em pontos percentuais. */
  discountPercent: number;
  /** Percentual que o adquirente retém do que entrou. */
  feePercent: number;
  /** Parte fixa da taxa do adquirente, em reais. */
  feeFixed: number;
  /** Comissão de parceiro, em pontos percentuais do que entrou. */
  commissionPercent: number;
}

export interface PriceOutcome {
  price: number;
  discount: number;
  /** O que de fato entrou: preço menos desconto. */
  received: number;
  fee: number;
  commission: number;
  percentCost: number;
  fixedCost: number;
  /** O que sobra depois de tudo. Negativo é prejuízo, e aparece como tal. */
  net: number;
  /**
   * Margem sobre o RECEBIDO. Null quando não entrou nada, e null também quando
   * o custo da peça não é conhecido — nesse caso `net` está contando um custo
   * que ninguém informou, e uma porcentagem em cima disso seria invenção.
   */
  marginPercent: number | null;
  /** False quando o custo da peça não foi cadastrado. */
  costKnown: boolean;
}

/** O que sobra ao vender por `price` neste cenário. */
export function marginAt(
  price: number,
  composition: PriceComposition,
  scenario: PriceScenario,
): PriceOutcome {
  const discount = round2((price * scenario.discountPercent) / 100);
  const received = round2(price - discount);

  const fee = round2((received * scenario.feePercent) / 100 + scenario.feeFixed);
  const commission = round2((received * scenario.commissionPercent) / 100);
  const percentCost = round2((received * composition.percentCost) / 100);
  const fixedCost = fixedCostOf(composition);

  const net = round2(received - fee - commission - percentCost - fixedCost);

  return {
    price: round2(price),
    discount,
    received,
    fee,
    commission,
    percentCost,
    fixedCost,
    net,
    marginPercent:
      received === 0 || composition.unitCost === null
        ? null
        : round2((net / received) * 100),
    costKnown: composition.unitCost !== null,
  };
}

/**
 * O preço de etiqueta que entrega `targetMarginPercent` neste cenário.
 *
 * Null quando não existe preço possível — o que acontece em dois casos reais e
 * não é erro: sem custo cadastrado (não há o que precificar) e quando as
 * porcentagens somam 100% ou mais (cada real a mais na etiqueta é integralmente
 * consumido). Devolver um número nesses casos seria devolver um absurdo, e um
 * absurdo numa tela de preço vira decisão errada.
 */
export function suggestPrice(
  composition: PriceComposition,
  scenario: PriceScenario,
  targetMarginPercent: number,
): number | null {
  // Sem o custo da peça não existe preço a sugerir, por mais regras que existam.
  // A checagem vem ANTES da soma de propósito: `fixed > 0` era verdadeiro com
  // uma embalagem de R$ 2,80 e um custo nulo, e a conta seguia como se a peça
  // fosse de graça.
  if (composition.unitCost === null) return null;

  const fixed = fixedCostOf(composition) + scenario.feeFixed;
  if (fixed <= 0) return null;

  const consumed =
    (scenario.feePercent +
      scenario.commissionPercent +
      composition.percentCost +
      targetMarginPercent) /
    100;

  if (consumed >= 1) return null;

  const received = fixed / (1 - consumed);
  const keptAfterDiscount = 1 - scenario.discountPercent / 100;
  if (keptAfterDiscount <= 0) return null;

  return round2(received / keptAfterDiscount);
}
