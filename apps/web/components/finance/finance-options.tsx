import type { ExpenseCategory } from '@/types/api';

/**
 * The labels, in the language the shopkeeper actually uses.
 *
 * Not a translation of the accounting terms: "aporte" and "pró-labore" are
 * words a beginner does not use about their own money, and a screen that speaks
 * them gets filled in wrong or not at all.
 */

export const EXPENSE_CATEGORY_LABELS: Record<ExpenseCategory, string> = {
  PESSOAS: 'Pessoas',
  FERRAMENTAS: 'Ferramentas e planos',
  INSUMOS: 'Insumos',
  MARKETING: 'Marketing e anúncios',
  EQUIPAMENTO: 'Equipamento',
  IMPOSTOS: 'Impostos',
  FRETE_ENVIO: 'Frete pra mandar pro cliente',
  COMPRA_MERCADORIA: 'Compra de mercadoria pra vender',
  FRETE_COMPRA: 'Frete que eu paguei pra receber',
  OUTROS: 'Outros',
};

/**
 * Why a category does not reduce the month. Shown next to it, because "isso não
 * é gasto do mês" reads like a bug until the reason is on screen.
 */
export const CASH_ONLY_REASON: Partial<Record<ExpenseCategory, string>> = {
  COMPRA_MERCADORIA: 'Vira custo quando a peça vender, não agora.',
  FRETE_COMPRA: 'Faz parte do custo da peça, não do mês.',
};

/** Ordered for the picker: what a small store spends on most, first. */
export const EXPENSE_CATEGORY_ORDER: ExpenseCategory[] = [
  'FERRAMENTAS',
  'INSUMOS',
  'MARKETING',
  'COMPRA_MERCADORIA',
  'FRETE_ENVIO',
  'FRETE_COMPRA',
  'PESSOAS',
  'EQUIPAMENTO',
  'IMPOSTOS',
  'OUTROS',
];

/**
 * The two things the operator must NOT type in here, and why.
 *
 * Both are already subtracted from every order by the profit engine, and both
 * arrive as a bill at the end of the month — which is exactly what makes them
 * look like an expense waiting to be entered. This is the most likely way to
 * count the same money twice.
 */
export const DO_NOT_ENTER = [
  {
    what: 'Taxa da maquininha e do Pix',
    why: 'Já é descontada em cada venda pelas regras de taxa.',
  },
  {
    what: 'Pagamento de comissão a parceiro',
    why: 'Já é descontado na venda. Use a tela de Parceiros.',
  },
];

/** `YYYY-MM` as a person reads it. */
export function formatMonth(month: string): string {
  const [year, index] = month.split('-');
  const names = [
    'janeiro',
    'fevereiro',
    'março',
    'abril',
    'maio',
    'junho',
    'julho',
    'agosto',
    'setembro',
    'outubro',
    'novembro',
    'dezembro',
  ];
  return `${names[Number(index) - 1]} de ${year}`;
}

/** The month before / after `YYYY-MM`, for the period arrows. */
export function stepMonth(month: string, delta: number): string {
  const [year, index] = month.split('-').map(Number);
  const total = year * 12 + (index - 1) + delta;
  const shiftedYear = Math.floor(total / 12);
  const shiftedMonth = total - shiftedYear * 12 + 1;
  return `${shiftedYear}-${String(shiftedMonth).padStart(2, '0')}`;
}
