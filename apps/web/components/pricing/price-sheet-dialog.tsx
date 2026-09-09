'use client';

import * as React from 'react';
import { Check, Loader2, TriangleAlert } from 'lucide-react';
import { toast } from 'sonner';

import { loadPriceSheet } from '@/app/(dashboard)/pricing/costs/actions';
import { updateVariant } from '@/app/(dashboard)/products/actions';
import { Button } from '@/components/ui/button';
import {
  ORDER_CHANNEL_LABELS,
  formatPercentValue,
} from '@/components/pricing/pricing-options';
import { Money } from '@/components/shared/money';
import { Badge } from '@/components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { formatCurrency } from '@/lib/format';
import { cn } from '@/lib/utils';
import type {
  OrderChannel,
  PriceSheet,
  PriceSheetComponent,
  PriceSheetScenario,
} from '@/types/api';

/**
 * Quanto cobrar por esta peça, e o que sobra em cada forma de pagamento.
 *
 * O resto do módulo responde "quanto eu lucrei". Esta tela responde a pergunta
 * que vem antes de vender, e ela tem duas armadilhas que o painel existe para
 * evitar:
 *
 * - **Markup não é margem.** Custo 40 com "60%" não é 64. Margem se mede sobre
 *   a venda, e o servidor resolve a álgebra.
 * - **A conta é circular.** Taxa e custo percentual incidem sobre o preço, que é
 *   a incógnita.
 *
 * Nada aqui escreve nada: nem no painel, nem na loja. É um "e se".
 */

interface PriceSheetDialogProps {
  variantId: string | null;
  /** Necessário para APLICAR o preço: o endpoint é por produto e variação. */
  productId: string | null;
  onClose: () => void;
}

const CHANNELS = Object.keys(ORDER_CHANNEL_LABELS) as OrderChannel[];

export function PriceSheetDialog({
  variantId,
  productId,
  onClose,
}: PriceSheetDialogProps) {
  const [targetMargin, setTargetMargin] = React.useState('60');
  const [commission, setCommission] = React.useState('0');
  const [pixDiscount, setPixDiscount] = React.useState('0');
  const [channel, setChannel] = React.useState<OrderChannel>('ONLINE_STORE');

  const [fetched, setFetched] = React.useState<PriceSheet | null>(null);
  const [failure, setFailure] = React.useState<{ variantId: string; message: string } | null>(
    null,
  );
  const [loading, setLoading] = React.useState(false);
  const [scenarioKey, setScenarioKey] = React.useState<string | null>(null);
  const [applying, startApplying] = React.useTransition();

  // Um pedido por parada de digitação, não por tecla: a conta é do servidor, e
  // cada tecla seria uma requisição que ninguém pediu.
  React.useEffect(() => {
    if (!variantId) return;

    let cancelled = false;

    const timer = setTimeout(() => {
      setLoading(true);

      void loadPriceSheet({
        variantId,
        targetMargin: clamp(parseNumber(targetMargin) ?? 60, 0, 95),
        commissionPercent: clamp(parseNumber(commission) ?? 0, 0, 90),
        pixDiscountPercent: clamp(parseNumber(pixDiscount) ?? 0, 0, 99),
        channel,
      }).then((result) => {
        if (cancelled) return;
        setLoading(false);
        if (result.ok) {
          setFetched(result.sheet);
          setFailure(null);
        } else {
          setFailure({ variantId, message: result.message });
        }
      });
    }, 350);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [variantId, targetMargin, commission, pixDiscount, channel]);

  // Derivado em vez de limpo por efeito: a ficha na tela é sempre a da variação
  // que está sendo pedida agora, então trocar de peça nunca mostra por um
  // instante os números da anterior — que numa tela de preço é o pior tipo de
  // erro, porque não parece erro.
  const sheet = fetched !== null && fetched.variantId === variantId ? fetched : null;
  const error = failure !== null && failure.variantId === variantId ? failure.message : null;

  const scenarios = sheet?.scenarios ?? [];
  const selected =
    scenarios.find((scenario) => scenario.key === scenarioKey) ?? scenarios[0] ?? null;

  return (
    <Dialog open={variantId !== null} onOpenChange={(next) => (next ? null : onClose())}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>
            {sheet
              ? `${sheet.productName}${sheet.variantName ? ` — ${sheet.variantName}` : ''}`
              : 'Ficha de preço'}
          </DialogTitle>
          <DialogDescription>
            Quanto cobrar para chegar na margem que você quer, e o que sobra em cada forma de
            pagamento. Nada aqui altera preço — nem no painel, nem na loja.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-3 rounded-lg border bg-muted/40 p-3 sm:grid-cols-4">
          <Field
            id="sheet-margin"
            label="Margem alvo (%)"
            value={targetMargin}
            onChange={setTargetMargin}
            placeholder="60"
          />
          <Field
            id="sheet-pix"
            label="Desconto no Pix (%)"
            value={pixDiscount}
            onChange={setPixDiscount}
            placeholder="5"
          />
          <Field
            id="sheet-commission"
            label="Comissão (%)"
            value={commission}
            onChange={setCommission}
            placeholder="10"
          />
          <div className="space-y-1.5">
            <Label htmlFor="sheet-channel">Canal</Label>
            <Select value={channel} onValueChange={(value) => setChannel(value as OrderChannel)}>
              <SelectTrigger id="sheet-channel" size="sm">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {CHANNELS.map((option) => (
                  <SelectItem key={option} value={option}>
                    {ORDER_CHANNEL_LABELS[option]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        {error ? (
          <p className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
            <TriangleAlert className="size-4 shrink-0" aria-hidden />
            {error}
          </p>
        ) : null}

        {!sheet && loading ? (
          <p className="flex items-center gap-2 p-6 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" aria-hidden />
            Montando a ficha…
          </p>
        ) : null}

        {sheet ? (
          <>
            <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1 text-sm">
              <span className="text-muted-foreground">
                Preço hoje{' '}
                <strong className="tabular font-medium text-foreground">
                  <Money value={sheet.price} />
                </strong>
              </span>
              <span className="text-muted-foreground">
                Custo da peça{' '}
                {sheet.costPrice === null ? (
                  <Badge variant="warning">não cadastrado</Badge>
                ) : (
                  <strong className="tabular font-medium text-foreground">
                    <Money value={sheet.costPrice} />
                  </strong>
                )}
              </span>
              {sheet.sku ? (
                <span className="tabular text-xs text-muted-foreground">SKU {sheet.sku}</span>
              ) : null}
            </div>

            {sheet.costPrice === null ? (
              <p className="rounded-lg border border-warning/40 bg-warning/10 p-3 text-xs text-foreground">
                Sem custo cadastrado não existe preço a sugerir: qualquer margem sobre custo
                zero é infinita. Preencha o custo na fila e volte aqui.
              </p>
            ) : null}

            <div className={cn('overflow-x-auto', loading && 'opacity-60')}>
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-xs text-muted-foreground">
                    <th className="py-2 pr-3 text-left font-medium">Forma de pagamento</th>
                    <th className="px-3 py-2 text-right font-medium">Taxa</th>
                    <th className="px-3 py-2 text-right font-medium">Sobra hoje</th>
                    <th className="px-3 py-2 text-right font-medium">Margem hoje</th>
                    <th className="px-3 py-2 text-right font-medium">
                      Preço p/ {formatPercentValue(sheet.targetMarginPercent)}
                    </th>
                    <th className="py-2 pl-3 text-right font-medium">Diferença</th>
                  </tr>
                </thead>
                <tbody>
                  {scenarios.map((scenario) => (
                    <ScenarioRow
                      key={scenario.key}
                      scenario={scenario}
                      price={sheet.price}
                      active={selected?.key === scenario.key}
                      onSelect={() => setScenarioKey(scenario.key)}
                    />
                  ))}
                </tbody>
              </table>
            </div>

            {selected ? (
              <Breakdown
                scenario={selected}
                onApply={
                  // Só existe botão quando existe preço a aplicar E quando quem
                  // abriu a ficha disse de qual produto ela é. Aplicar preço é a
                  // única coisa nesta tela que sai daqui e chega na vitrine.
                  productId !== null && variantId !== null && selected.suggestedPrice !== null
                    ? () =>
                        applyPrice(
                          productId,
                          variantId,
                          selected.suggestedPrice as number,
                          sheet.price,
                          startApplying,
                        )
                    : undefined
                }
                applying={applying}
              />
            ) : null}

            <dl className="space-y-1 rounded-lg border border-dashed p-3 text-xs text-muted-foreground">
              {Object.entries(sheet.definitions).map(([key, text]) => (
                <div key={key} className="flex gap-2">
                  <dt className="font-medium text-foreground">{DEFINITION_LABELS[key] ?? key}</dt>
                  <dd>{text}</dd>
                </div>
              ))}
            </dl>
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

const DEFINITION_LABELS: Record<string, string> = {
  recebido: 'Recebido',
  taxa: 'Taxa',
  custoPeca: 'Custo da peça',
  componentes: 'Componentes',
  margem: 'Margem',
  precoSugerido: 'Preço sugerido',
};

function ScenarioRow({
  scenario,
  price,
  active,
  onSelect,
}: {
  scenario: PriceSheetScenario;
  price: number;
  active: boolean;
  onSelect: () => void;
}) {
  const delta = scenario.suggestedPrice === null ? null : scenario.suggestedPrice - price;

  return (
    <tr
      className={cn(
        'cursor-pointer border-b border-border/60 transition-colors hover:bg-muted/50',
        active && 'bg-muted/60',
      )}
      onClick={onSelect}
    >
      <td className="py-2 pr-3">
        <button type="button" className="text-left font-medium" aria-pressed={active}>
          {scenario.label}
        </button>
        <span className="flex flex-wrap items-center gap-1">
          {!scenario.hasFeeRule ? (
            <Badge variant="warning">sem regra de taxa</Badge>
          ) : null}
          {scenario.discountPercent > 0 ? (
            <Badge variant="secondary">
              −{formatPercentValue(scenario.discountPercent)} no checkout
            </Badge>
          ) : null}
        </span>
      </td>
      <td className="tabular px-3 py-2 text-right text-muted-foreground">
        {scenario.hasFeeRule
          ? `${formatPercentValue(scenario.feePercent)}${
              scenario.feeFixed > 0 ? ' + fixo' : ''
            }`
          : '—'}
      </td>
      <td
        className={cn(
          'tabular px-3 py-2 text-right',
          scenario.current.net < 0 && 'text-destructive',
        )}
      >
        <Money value={scenario.current.net} />
      </td>
      <td
        className={cn(
          'tabular px-3 py-2 text-right',
          scenario.current.marginPercent !== null &&
            scenario.current.marginPercent < 0 &&
            'text-destructive',
        )}
      >
        {scenario.current.marginPercent === null
          ? '—'
          : formatPercentValue(scenario.current.marginPercent)}
      </td>
      <td className="tabular px-3 py-2 text-right font-medium">
        {scenario.suggestedPrice === null ? (
          <span className="text-muted-foreground">—</span>
        ) : (
          <Money value={scenario.suggestedPrice} />
        )}
      </td>
      <td
        className={cn(
          'tabular py-2 pl-3 text-right text-xs',
          delta !== null && delta > 0 && 'text-warning-foreground dark:text-warning',
          delta !== null && delta <= 0 && 'text-success',
        )}
      >
        {delta === null ? (
          <span className="text-muted-foreground">—</span>
        ) : (
          <>
            {delta > 0 ? '+' : ''}
            <Money value={delta} />
          </>
        )}
      </td>
    </tr>
  );
}

/**
 * De onde vem cada real, no cenário escolhido.
 *
 * É o pedido explícito do dono da loja: o dinheiro que sai por comissão, taxa,
 * impressão ou marketing tem que ficar VISÍVEL na precificação da peça, mesmo
 * quando já foi descontado em outro lugar do painel. Ver não é contar duas
 * vezes — o total da coluna é o que sobra, uma vez só.
 */
function Breakdown({
  scenario,
  onApply,
  applying,
}: {
  scenario: PriceSheetScenario;
  onApply?: () => void;
  applying?: boolean;
}) {
  const rows: Array<{ label: string; today: number; suggested: number | null; sign: -1 | 1 }> = [
    { label: 'Preço de etiqueta', today: scenario.current.price, suggested: scenario.suggested?.price ?? null, sign: 1 },
    { label: 'Desconto no checkout', today: scenario.current.discount, suggested: scenario.suggested?.discount ?? null, sign: -1 },
    { label: 'Taxa do pagamento', today: scenario.current.fee, suggested: scenario.suggested?.fee ?? null, sign: -1 },
    { label: 'Comissão de parceiro', today: scenario.current.commission, suggested: scenario.suggested?.commission ?? null, sign: -1 },
    { label: 'Custo fixo por peça', today: scenario.current.fixedCost, suggested: scenario.suggested?.fixedCost ?? null, sign: -1 },
    { label: 'Custos percentuais', today: scenario.current.percentCost, suggested: scenario.suggested?.percentCost ?? null, sign: -1 },
  ];

  return (
    <div className="rounded-lg border">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2.5">
        <div className="min-w-0">
          <h4 className="font-medium">{scenario.label}: de onde vem cada real</h4>
          <span className="text-xs text-muted-foreground">
            Recebido de <Money value={scenario.current.received} /> hoje
          </span>
        </div>
        {onApply && scenario.suggestedPrice !== null ? (
          <Button size="sm" variant="outline" onClick={onApply} disabled={applying}>
            {applying ? (
              <Loader2 className="animate-spin" aria-hidden />
            ) : (
              <Check aria-hidden />
            )}
            Aplicar <Money value={scenario.suggestedPrice} />
          </Button>
        ) : null}
      </div>

      <table className="w-full text-sm">
        <thead>
          <tr className="text-xs text-muted-foreground">
            <th className="py-2 pr-3 pl-4 text-left font-medium">Linha</th>
            <th className="px-3 py-2 text-right font-medium">Preço de hoje</th>
            <th className="py-2 pr-4 pl-3 text-right font-medium">Preço sugerido</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.label} className="border-t border-border/60">
              <td className="py-1.5 pr-3 pl-4">{row.label}</td>
              <td className="tabular px-3 py-1.5 text-right">
                {row.today === 0 ? (
                  <span className="text-muted-foreground">—</span>
                ) : (
                  <>
                    {row.sign === -1 ? '−' : ''}
                    <Money value={row.today} />
                  </>
                )}
              </td>
              <td className="tabular py-1.5 pr-4 pl-3 text-right">
                {row.suggested === null ? (
                  <span className="text-muted-foreground">—</span>
                ) : row.suggested === 0 ? (
                  <span className="text-muted-foreground">—</span>
                ) : (
                  <>
                    {row.sign === -1 ? '−' : ''}
                    <Money value={row.suggested} />
                  </>
                )}
              </td>
            </tr>
          ))}

          <tr className="border-t bg-muted/40 font-medium">
            <td className="py-2 pr-3 pl-4">Sobra</td>
            <td
              className={cn(
                'tabular px-3 py-2 text-right',
                scenario.current.net < 0 && 'text-destructive',
              )}
            >
              <Money value={scenario.current.net} />
              {scenario.current.marginPercent !== null ? (
                <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                  {formatPercentValue(scenario.current.marginPercent)}
                </span>
              ) : null}
            </td>
            <td className="tabular py-2 pr-4 pl-3 text-right">
              {scenario.suggested === null ? (
                <span className="text-muted-foreground">—</span>
              ) : (
                <>
                  <Money value={scenario.suggested.net} />
                  {scenario.suggested.marginPercent !== null ? (
                    <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                      {formatPercentValue(scenario.suggested.marginPercent)}
                    </span>
                  ) : null}
                </>
              )}
            </td>
          </tr>
        </tbody>
      </table>

      {scenario.components.length > 0 ? (
        <div className="border-t px-4 py-3">
          <p className="mb-2 text-xs font-medium text-muted-foreground">
            Componentes de custo que incidem aqui
          </p>
          <ul className="space-y-1.5">
            {scenario.components.map((component) => (
              <ComponentLine key={component.label} component={component} />
            ))}
          </ul>
        </div>
      ) : (
        <p className="border-t px-4 py-3 text-xs text-muted-foreground">
          Nenhuma regra de custo incide nesta venda. O custo da peça é tudo que está sendo
          descontado — impressão, embalagem e marketing, se existem, estão dentro dele.
        </p>
      )}
    </div>
  );
}

function ComponentLine({ component }: { component: PriceSheetComponent }) {
  return (
    <li className="flex items-center justify-between gap-3 text-sm">
      <span className="flex min-w-0 flex-wrap items-center gap-1.5">
        <span className="truncate font-medium">{component.label}</span>
        <Badge variant="outline">{SCOPE_LABELS[component.scope]}</Badge>
        {component.conditional ? <Badge variant="secondary">condicional</Badge> : null}
      </span>
      <span className="tabular whitespace-nowrap text-muted-foreground">
        {component.basis === 'PER_UNIT'
          ? <Money value={component.value} />
          : `${formatPercentValue(component.value)} = `}
        {component.basis === 'PERCENT_OF_PRICE' ? <Money value={component.amount} /> : null}
      </span>
    </li>
  );
}

const SCOPE_LABELS: Record<PriceSheetComponent['scope'], string> = {
  STORE: 'loja',
  CATEGORY: 'categoria',
  PRODUCT: 'produto',
  VARIANT: 'variação',
};

function Field({
  id,
  label,
  value,
  onChange,
  placeholder,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        inputMode="decimal"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        className="tabular h-8 text-right"
      />
    </div>
  );
}

/**
 * A única escrita desta tela, e a que sai daqui.
 *
 * O resto da ficha é um "e se": ela lê, calcula e não toca em nada. Aplicar o
 * preço é outra coisa — preço é dado da vitrine e vai para a plataforma —, então
 * a confirmação diz os dois números antes de agir, e diz para onde vai.
 */
function applyPrice(
  productId: string,
  variantId: string,
  suggested: number,
  currentPrice: number,
  start: React.TransitionStartFunction,
): void {
  const ok = window.confirm(
    `Mudar o preço de ${formatCurrency(currentPrice)} para ${formatCurrency(suggested)}?\n\n` +
      'Preço é dado da vitrine: isto vai para a sua loja e passa a valer para quem estiver ' +
      'comprando. Só esta variação é alterada.',
  );
  if (!ok) return;

  start(async () => {
    const result = await updateVariant(productId, variantId, { price: suggested });

    if (!result.ok) {
      toast.error(result.message);
      return;
    }

    toast.success(`Preço atualizado para ${formatCurrency(suggested)}.`);
    if (result.warning) toast.warning(result.warning);
  });
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function parseNumber(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed === '') return null;

  const normalized = trimmed.includes(',')
    ? trimmed.replace(/\./g, '').replace(',', '.')
    : trimmed;

  const value = Number(normalized);
  return Number.isFinite(value) ? value : null;
}
