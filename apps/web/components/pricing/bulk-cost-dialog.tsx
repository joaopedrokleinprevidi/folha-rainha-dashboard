'use client';

import * as React from 'react';
import { Layers, Loader2, Percent, Tag } from 'lucide-react';
import { toast } from 'sonner';

import {
  createCostRulesInBulk,
  type BulkCostRuleInput,
} from '@/app/(dashboard)/pricing/costs/actions';
import { ConditionPicker } from '@/components/pricing/rule-conditions';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { formatNumber } from '@/lib/format';
import type { CostRuleBasis, OrderChannel, PaymentMethodKind } from '@/types/api';

/**
 * Cadastro de custo em lote, com a fronteira dita em voz alta.
 *
 * As três abas fazem coisas diferentes com o mesmo dinheiro, e confundi-las é o
 * erro que faz o painel mentir:
 *
 * - **Valor por peça** e **Margem alvo** escrevem `costPrice`, UM número por
 *   variação. É o que você pagou pela peça pronta. Elas não salvam: preenchem o
 *   rascunho da tela para o operador conferir e salvar junto com o resto.
 * - **Componente de custo** cria uma REGRA com nome (impressão, embalagem,
 *   marketing), que aparece separada na ficha e incide em toda venda que casar
 *   com as condições. Ela salva na hora, porque não é rascunho de nada.
 *
 * O mesmo dinheiro entra em um dos dois, nunca nos dois — e é por isso que o
 * aviso fica fixo no rodapé em vez de escondido num tooltip.
 */

export interface BulkTarget {
  variantId: string;
  productId: string;
  price: number;
  /** O custo em vigor na TELA: o rascunho quando existe, senão o salvo. */
  costPrice: number | null;
}

export interface BulkCostEdit {
  variantId: string;
  costPrice: number;
}

interface BulkCostDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Variações no alcance da operação — já filtradas pela seleção da tela. */
  targets: BulkTarget[];
  /** Produtos no alcance, para o escopo `PRODUCT` das regras. */
  productIds: string[];
  /** Categorias que os produtos da página usam, para o escopo `CATEGORY`. */
  categories: string[];
  /** True quando o alcance é a página inteira porque nada foi marcado. */
  wholePage: boolean;
  onApplyCosts: (edits: BulkCostEdit[]) => void;
}

type FillMode = 'set' | 'add';

export function BulkCostDialog({
  open,
  onOpenChange,
  targets,
  productIds,
  categories,
  wholePage,
  onApplyCosts,
}: BulkCostDialogProps) {
  const [tab, setTab] = React.useState('valor');

  // Aba "valor por peça"
  const [amount, setAmount] = React.useState('');
  const [fillMode, setFillMode] = React.useState<FillMode>('set');
  const [onlyEmptyAmount, setOnlyEmptyAmount] = React.useState(true);

  // Aba "margem alvo"
  const [margin, setMargin] = React.useState('');
  const [onlyEmptyMargin, setOnlyEmptyMargin] = React.useState(true);

  // Aba "componente de custo"
  const [label, setLabel] = React.useState('');
  const [basis, setBasis] = React.useState<CostRuleBasis>('PER_UNIT');
  const [ruleValue, setRuleValue] = React.useState('');
  const [ruleScope, setRuleScope] = React.useState<'PRODUCT' | 'CATEGORY'>('PRODUCT');
  const [category, setCategory] = React.useState(categories[0] ?? '');
  const [methods, setMethods] = React.useState<PaymentMethodKind[]>([]);
  const [channels, setChannels] = React.useState<OrderChannel[]>([]);
  const [saving, startSaving] = React.useTransition();

  const empty = targets.filter((target) => target.costPrice === null).length;

  function applyAmount() {
    const value = parseNumber(amount);
    if (value === null || value < 0) {
      toast.error('Informe um valor de custo válido.');
      return;
    }

    const edits: BulkCostEdit[] = [];
    for (const target of targets) {
      if (onlyEmptyAmount && target.costPrice !== null) continue;
      const base = fillMode === 'add' ? (target.costPrice ?? 0) : 0;
      edits.push({ variantId: target.variantId, costPrice: round2(base + value) });
    }

    finish(edits, 'valor');
  }

  function applyMargin() {
    const value = parseNumber(margin);
    if (value === null || value < 0 || value > 99) {
      toast.error('Informe uma margem alvo entre 0 e 99%.');
      return;
    }

    const edits: BulkCostEdit[] = [];
    for (const target of targets) {
      if (onlyEmptyMargin && target.costPrice !== null) continue;
      // Sem preço não existe margem para inverter, e um custo zero aqui seria
      // uma peça "de graça" que o lucro contaria como pura sobra.
      if (target.price <= 0) continue;
      // margem = (preço − custo) / preço, resolvida para o custo. É a conta do
      // servidor ao contrário; o valor definitivo volta de lá depois de salvar.
      edits.push({
        variantId: target.variantId,
        costPrice: round2(target.price * (1 - value / 100)),
      });
    }

    finish(edits, 'margem');
  }

  function finish(edits: BulkCostEdit[], from: 'valor' | 'margem') {
    if (edits.length === 0) {
      toast.info(
        from === 'margem' && targets.every((target) => target.price <= 0)
          ? 'Nenhuma variação com preço para calcular o custo.'
          : 'Nenhuma variação no alcance atende ao filtro escolhido.',
      );
      return;
    }

    onApplyCosts(edits);
    onOpenChange(false);
    toast.success(
      `${formatNumber(edits.length)} ${
        edits.length === 1 ? 'custo preenchido' : 'custos preenchidos'
      }. Confira na lista e salve.`,
    );
  }

  function submitRule() {
    const value = parseNumber(ruleValue);
    if (value === null) {
      toast.error('Informe o valor do componente de custo.');
      return;
    }

    const input: BulkCostRuleInput = {
      label,
      basis,
      value,
      scope: ruleScope,
      productIds: ruleScope === 'PRODUCT' ? productIds : undefined,
      categoryName: ruleScope === 'CATEGORY' ? category : undefined,
      paymentMethods: methods,
      channels,
    };

    startSaving(async () => {
      const result = await createCostRulesInBulk(input);

      if (!result.ok) {
        toast.error(result.message);
        return;
      }

      setLabel('');
      setRuleValue('');
      setMethods([]);
      setChannels([]);
      onOpenChange(false);
      toast.success(result.message);
    });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Cadastrar custos em lote</DialogTitle>
          <DialogDescription>
            {wholePage
              ? `Alcance: os ${formatNumber(productIds.length)} produtos desta página`
              : `Alcance: ${formatNumber(productIds.length)} ${
                  productIds.length === 1 ? 'produto marcado' : 'produtos marcados'
                }`}{' '}
            — {formatNumber(targets.length)}{' '}
            {targets.length === 1 ? 'variação' : 'variações'}, {formatNumber(empty)} sem custo.
          </DialogDescription>
        </DialogHeader>

        <Tabs value={tab} onValueChange={setTab}>
          <TabsList className="w-full">
            <TabsTrigger value="valor" className="flex-1">
              <Tag aria-hidden />
              Valor por peça
            </TabsTrigger>
            <TabsTrigger value="margem" className="flex-1">
              <Percent aria-hidden />
              Margem alvo
            </TabsTrigger>
            <TabsTrigger value="regra" className="flex-1">
              <Layers aria-hidden />
              Componente
            </TabsTrigger>
          </TabsList>

          {/* --- Valor por peça ------------------------------------------ */}
          <TabsContent value="valor" className="space-y-4 pt-4">
            <p className="text-sm text-muted-foreground">
              Escreve o <strong className="font-medium text-foreground">custo da peça</strong>{' '}
              nas variações do alcance. Um número por variação, sem nome e sem histórico — a
              peça pronta.
            </p>

            <div className="flex flex-wrap items-end gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="bulk-amount">Custo por peça (R$)</Label>
                <Input
                  id="bulk-amount"
                  inputMode="decimal"
                  value={amount}
                  onChange={(event) => setAmount(event.target.value)}
                  placeholder="32,00"
                  className="tabular h-9 w-32 text-right"
                />
              </div>

              <div className="space-y-1.5">
                <span className="text-sm font-medium">Como aplicar</span>
                <div className="flex gap-1.5">
                  <ModeButton
                    active={fillMode === 'set'}
                    onClick={() => setFillMode('set')}
                    label="Definir"
                  />
                  <ModeButton
                    active={fillMode === 'add'}
                    onClick={() => setFillMode('add')}
                    label="Somar ao atual"
                  />
                </div>
              </div>
            </div>

            <Toggle
              id="bulk-only-empty-amount"
              checked={onlyEmptyAmount}
              onChange={setOnlyEmptyAmount}
              label="Somente as variações sem custo"
              hint="Desmarcar sobrescreve custos que já foram conferidos."
            />

            <DialogFooter>
              <Button variant="ghost" onClick={() => onOpenChange(false)}>
                Cancelar
              </Button>
              <Button onClick={applyAmount}>Preencher no rascunho</Button>
            </DialogFooter>
          </TabsContent>

          {/* --- Margem alvo --------------------------------------------- */}
          <TabsContent value="margem" className="space-y-4 pt-4">
            <p className="text-sm text-muted-foreground">
              Deriva o custo a partir do preço de venda de cada variação, para chegar na
              margem que você quer. Serve para começar de algum lugar quando o custo real
              ainda não foi levantado.
            </p>

            <div className="space-y-1.5">
              <Label htmlFor="bulk-margin">Margem alvo (%)</Label>
              <Input
                id="bulk-margin"
                inputMode="decimal"
                value={margin}
                onChange={(event) => setMargin(event.target.value)}
                placeholder="60"
                className="tabular h-9 w-24 text-right"
              />
            </div>

            <Toggle
              id="bulk-only-empty-margin"
              checked={onlyEmptyMargin}
              onChange={setOnlyEmptyMargin}
              label="Somente as variações sem custo"
              hint="Desmarcar substitui o custo real por um custo estimado. Raramente é o que você quer."
            />

            <p className="rounded-lg border border-warning/40 bg-warning/10 p-3 text-xs text-foreground">
              Custo estimado a partir do preço é um chute com aparência de conta. Ele tira a
              tela do zero, mas o lucro só fica verdadeiro quando o custo real entra.
            </p>

            <DialogFooter>
              <Button variant="ghost" onClick={() => onOpenChange(false)}>
                Cancelar
              </Button>
              <Button onClick={applyMargin}>Preencher no rascunho</Button>
            </DialogFooter>
          </TabsContent>

          {/* --- Componente de custo (regra) ----------------------------- */}
          <TabsContent value="regra" className="space-y-4 pt-4">
            <p className="text-sm text-muted-foreground">
              Cria uma{' '}
              <strong className="font-medium text-foreground">regra de custo</strong> com nome.
              Ela aparece separada na ficha de preço, incide em toda venda que casar com as
              condições, e pode ser encerrada num dia sem reescrever os meses fechados.
            </p>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="rule-label">Nome do custo</Label>
                <Input
                  id="rule-label"
                  value={label}
                  onChange={(event) => setLabel(event.target.value)}
                  placeholder="Impressão, embalagem, marketing…"
                />
                <p className="text-xs text-muted-foreground">
                  O nome é a chave: o mesmo nome em um nível mais específico substitui, nomes
                  diferentes somam.
                </p>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="rule-basis">Tipo</Label>
                <Select
                  value={basis}
                  onValueChange={(value) => setBasis(value as CostRuleBasis)}
                >
                  <SelectTrigger id="rule-basis">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="PER_UNIT">Valor fixo por peça (R$)</SelectItem>
                    <SelectItem value="PERCENT_OF_PRICE">Porcentagem do preço (%)</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="rule-value">
                  {basis === 'PER_UNIT' ? 'Valor (R$)' : 'Porcentagem (%)'}
                </Label>
                <Input
                  id="rule-value"
                  inputMode="decimal"
                  value={ruleValue}
                  onChange={(event) => setRuleValue(event.target.value)}
                  placeholder={basis === 'PER_UNIT' ? '8,00' : '10'}
                  className="tabular text-right"
                />
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <span className="text-sm font-medium">Onde aplicar</span>
                <div className="flex flex-wrap items-center gap-1.5">
                  <ModeButton
                    active={ruleScope === 'PRODUCT'}
                    onClick={() => setRuleScope('PRODUCT')}
                    label={`${formatNumber(productIds.length)} ${
                      productIds.length === 1 ? 'produto do alcance' : 'produtos do alcance'
                    }`}
                  />
                  <ModeButton
                    active={ruleScope === 'CATEGORY'}
                    onClick={() => setRuleScope('CATEGORY')}
                    label="Uma categoria inteira"
                    disabled={categories.length === 0}
                  />
                  {ruleScope === 'CATEGORY' && categories.length > 0 ? (
                    <Select value={category} onValueChange={setCategory}>
                      <SelectTrigger size="sm" className="w-52">
                        <SelectValue placeholder="Escolha a categoria" />
                      </SelectTrigger>
                      <SelectContent>
                        {categories.map((name) => (
                          <SelectItem key={name} value={name}>
                            {name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : null}
                </div>
                <p className="text-xs text-muted-foreground">
                  Categoria alcança também os produtos que entrarem nela depois. Produto é uma
                  regra por produto, e some da lista quando você apaga.
                </p>
              </div>
            </div>

            <ConditionPicker
              methods={methods}
              channels={channels}
              onMethods={setMethods}
              onChannels={setChannels}
              disabled={saving}
            />

            <DialogFooter>
              <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={saving}>
                Cancelar
              </Button>
              <Button onClick={submitRule} disabled={saving}>
                {saving ? <Loader2 className="animate-spin" aria-hidden /> : null}
                Criar regra
              </Button>
            </DialogFooter>
          </TabsContent>
        </Tabs>

        <div className="rounded-lg border border-dashed p-3 text-xs text-muted-foreground">
          <p className="mb-1 font-medium text-foreground">
            <Badge variant="outline" className="mr-1.5">
              fronteira
            </Badge>
            O mesmo dinheiro entra em um lugar só.
          </p>
          <p>
            <strong className="font-medium text-foreground">Custo da peça</strong> é o total
            que você pagou pela peça pronta.{' '}
            <strong className="font-medium text-foreground">Componente de custo</strong> é uma
            parcela com nome, cobrada por fora. Se a impressão já está dentro dos R$ 32 da
            peça, criar uma regra de impressão de R$ 8 conta oito reais duas vezes e a margem
            aparece menor do que é.
          </p>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// --- Pequenos controles ----------------------------------------------------

function ModeButton({
  active,
  onClick,
  label,
  disabled,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <Button
      type="button"
      size="sm"
      variant={active ? 'default' : 'outline'}
      aria-pressed={active}
      disabled={disabled}
      onClick={onClick}
    >
      {label}
    </Button>
  );
}

function Toggle({
  id,
  checked,
  onChange,
  label,
  hint,
}: {
  id: string;
  checked: boolean;
  onChange: (value: boolean) => void;
  label: string;
  hint: string;
}) {
  return (
    <div className="flex items-start gap-2">
      <input
        id={id}
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className="mt-0.5 size-4 accent-primary"
      />
      <div className="space-y-0.5">
        <Label htmlFor={id} className="font-normal">
          {label}
        </Label>
        <p className="text-xs text-muted-foreground">{hint}</p>
      </div>
    </div>
  );
}

// --- Puros -----------------------------------------------------------------

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/** Aceita o que um teclado brasileiro digita: "19,90", "19.90", "1.234,56". */
function parseNumber(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed === '') return null;

  const normalized = trimmed.includes(',')
    ? trimmed.replace(/\./g, '').replace(',', '.')
    : trimmed;

  const value = Number(normalized);
  return Number.isFinite(value) ? value : null;
}
