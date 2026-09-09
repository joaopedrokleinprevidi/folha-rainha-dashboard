import { Money } from '@/components/shared/money';
import { cn } from '@/lib/utils';
import type { ProfitBreakdown } from '@/types/api';

/**
 * The money story, told as a staircase: what came in, what each line took out,
 * and what was left.
 *
 * Deliberately plain divs instead of a chart library. A waterfall is nothing
 * but proportional widths, and building it from tokens means it survives dark
 * mode, prints, and a 390px screen without a canvas or an SVG viewBox.
 *
 * Nothing here is recomputed: every figure printed comes straight from the
 * engine's breakdown. The running totals exist only to place the bars, so a
 * floating-point cent in the geometry can never reach the screen as money.
 */

type Tone = 'total' | 'deduction' | 'credit' | 'result';

interface Step {
  key: string;
  label: string;
  /** Magnitude to print; the direction lives in `tone`. */
  amount: number;
  tone: Tone;
  hint?: string;
  /** Where the bar starts and ends in value space. */
  lo: number;
  hi: number;
}

interface ProfitWaterfallProps {
  breakdown: ProfitBreakdown;
  /** `PRICING_DEFINITIONS` as returned by the API. */
  definitions: Record<string, string>;
  className?: string;
}

const BAR_TONES: Record<Tone, string> = {
  total: 'bg-primary',
  deduction: 'bg-destructive/55',
  credit: 'bg-success/55',
  result: 'bg-success',
};

const SIGNS: Record<Tone, string> = {
  total: '',
  deduction: '−',
  credit: '+',
  result: '',
};

export function ProfitWaterfall({
  breakdown,
  definitions,
  className,
}: ProfitWaterfallProps) {
  const steps = buildSteps(breakdown, definitions);

  const floor = Math.min(0, ...steps.map((step) => step.lo));
  const ceiling = Math.max(0, ...steps.map((step) => step.hi));
  const span = ceiling - floor || 1;
  const zeroAt = ((0 - floor) / span) * 100;

  return (
    <ol className={cn('space-y-3.5', className)}>
      {steps.map((step) => {
        const left = ((step.lo - floor) / span) * 100;
        const width = ((step.hi - step.lo) / span) * 100;
        const result = step.tone === 'result';
        const negative = result && breakdown.netProfit < 0;

        return (
          <li
            key={step.key}
            className={cn('space-y-1.5', result && 'border-t border-border pt-3.5')}
          >
            <div className="flex items-baseline justify-between gap-3">
              <span
                title={step.hint}
                className={cn(
                  'min-w-0 truncate text-sm text-muted-foreground',
                  result && 'font-display text-base text-foreground',
                )}
              >
                {step.label}
              </span>
              <span
                className={cn(
                  'shrink-0 text-sm tabular text-foreground',
                  result && 'font-display text-lg',
                  negative && 'text-destructive',
                )}
              >
                {SIGNS[step.tone]}
                <Money value={step.amount} />
              </span>
            </div>

            <div className="relative h-2.5 w-full overflow-hidden rounded-full bg-muted">
              {floor < 0 ? (
                <span
                  className="absolute inset-y-0 w-px bg-border"
                  style={{ left: `${zeroAt}%` }}
                  aria-hidden
                />
              ) : null}
              <span
                className={cn(
                  'absolute inset-y-0 rounded-full',
                  negative ? BAR_TONES.deduction : BAR_TONES[step.tone],
                )}
                style={{
                  left: `${left}%`,
                  // A zero line still deserves its row — it is information —
                  // but a hairline is all it gets.
                  width: `${step.amount === 0 ? 0 : Math.max(width, 0.6)}%`,
                }}
                aria-hidden
              />
            </div>
          </li>
        );
      })}
    </ol>
  );
}

/**
 * The staircase. Each deduction's bar floats between the running total before
 * it and the running total after it, which is what makes the descent readable
 * instead of six bars all starting from the left edge.
 */
function buildSteps(
  breakdown: ProfitBreakdown,
  definitions: Record<string, string>,
): Step[] {
  const steps: Step[] = [
    {
      key: 'grossRevenue',
      label: 'Receita bruta',
      amount: breakdown.grossRevenue,
      tone: 'total',
      hint: definitions.grossRevenue,
      lo: 0,
      hi: breakdown.grossRevenue,
    },
  ];

  // Toda dedução que o motor aplica precisa estar AQUI. `ruleCosts` ficou de
  // fora quando as regras de custo entraram, e a omissão era invisível só
  // porque nenhuma regra existia: na primeira regra criada, a cascata deixaria
  // de fechar no lucro líquido sem nenhuma linha explicando a diferença.
  const deductions = [
    { key: 'discounts', label: 'Descontos', value: breakdown.discounts },
    { key: 'cogs', label: 'CMV', value: breakdown.cogs },
    { key: 'ruleCosts', label: 'Custos por regra', value: breakdown.ruleCosts },
    { key: 'paymentFee', label: 'Taxas de pagamento', value: breakdown.paymentFee },
    { key: 'commissions', label: 'Comissões', value: breakdown.commissions },
    { key: 'adjustments', label: 'Ajustes', value: breakdown.adjustments },
  ];

  let running = breakdown.grossRevenue;

  for (const deduction of deductions) {
    const before = running;
    running -= deduction.value;

    // A negative adjustment is money that came BACK — it climbs the staircase
    // instead of descending it, and the label has to say so.
    const credit = deduction.value < 0;

    steps.push({
      key: deduction.key,
      label: credit ? `${deduction.label} (crédito)` : deduction.label,
      amount: Math.abs(deduction.value),
      tone: credit ? 'credit' : 'deduction',
      hint: definitions[deduction.key],
      lo: credit ? before : running,
      hi: credit ? running : before,
    });
  }

  steps.push({
    key: 'netProfit',
    label: 'Lucro líquido',
    amount: breakdown.netProfit,
    tone: 'result',
    hint: definitions.netProfit,
    lo: Math.min(0, breakdown.netProfit),
    hi: Math.max(0, breakdown.netProfit),
  });

  return steps;
}
