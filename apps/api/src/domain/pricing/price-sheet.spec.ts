import type { CostRule } from './cost-rules';
import {
  MAX_SHEET_SCENARIOS,
  parseDiscounts,
  sheetScenarios,
  toComposition,
} from './price-sheet';
import type { FeeRule } from './profit';

function feeRule(overrides: Partial<FeeRule> = {}): FeeRule {
  return {
    id: 'fee-1',
    gateway: null,
    method: 'CREDIT_CARD',
    cardBrand: null,
    installmentsMin: null,
    installmentsMax: null,
    percentFee: 4.99,
    fixedFee: 0.49,
    priority: 0,
    isActive: true,
    ...overrides,
  };
}

function costRule(overrides: Partial<CostRule> = {}): CostRule {
  return {
    id: 'rule-1',
    label: 'Embalagem',
    scope: 'STORE',
    categoryName: null,
    productId: null,
    variantId: null,
    basis: 'PER_UNIT',
    value: 3.5,
    startsOn: null,
    endsOn: null,
    priority: 0,
    isActive: true,
    paymentMethods: [],
    channels: [],
    ...overrides,
  };
}

describe('sheetScenarios', () => {
  it('sempre mostra Pix e cartão à vista, mesmo sem nenhuma regra de taxa', () => {
    const shapes = sheetScenarios([]);

    expect(shapes.map((shape) => shape.key)).toEqual(['PIX', 'CREDIT_CARD']);
    // O cenário do cartão diz 1 parcela: é o que faz `resolveFeeRule` casar com
    // a regra do à vista em vez de cair na regra larga.
    expect(shapes[1]?.installments).toBe(1);
    expect(shapes[0]?.installments).toBeNull();
  });

  it('não duplica um método que também tem regra cadastrada', () => {
    const shapes = sheetScenarios([feeRule({ method: 'PIX', percentFee: 0.99 })]);

    expect(shapes.filter((shape) => shape.key === 'PIX')).toHaveLength(1);
  });

  it('acrescenta um cenário por faixa de parcelamento, na menor parcela da faixa', () => {
    const shapes = sheetScenarios([
      feeRule({ id: 'a', installmentsMin: 1, installmentsMax: 1 }),
      feeRule({ id: 'b', installmentsMin: 2, installmentsMax: 6, percentFee: 6.5 }),
      feeRule({ id: 'c', installmentsMin: 7, installmentsMax: 12, percentFee: 8.5 }),
    ]);

    expect(shapes.map((shape) => shape.key)).toEqual([
      'PIX',
      'CREDIT_CARD',
      'CREDIT_CARD_2X',
      'CREDIT_CARD_7X',
    ]);
    expect(shapes[2]?.installments).toBe(2);
    expect(shapes[2]?.label).toBe('Cartão em 2x');
  });

  it('acrescenta os outros métodos que a loja cobra', () => {
    const shapes = sheetScenarios([
      feeRule({ id: 'boleto', method: 'BOLETO', percentFee: 0, fixedFee: 3.49 }),
    ]);

    expect(shapes.map((shape) => shape.key)).toEqual(['PIX', 'CREDIT_CARD', 'BOLETO']);
  });

  it('ignora regra inativa: ela não cobra nada, então não é cenário', () => {
    const shapes = sheetScenarios([
      feeRule({ id: 'off', method: 'BOLETO', isActive: false }),
      feeRule({ id: 'off-band', installmentsMin: 3, isActive: false }),
    ]);

    expect(shapes.map((shape) => shape.key)).toEqual(['PIX', 'CREDIT_CARD']);
  });

  it('para no teto de cenários: mais que isso é tabela, não decisão', () => {
    const bands = Array.from({ length: 12 }, (_unused, index) =>
      feeRule({ id: `band-${index}`, installmentsMin: index + 2, installmentsMax: index + 2 }),
    );

    expect(sheetScenarios(bands)).toHaveLength(MAX_SHEET_SCENARIOS);
  });
});

describe('toComposition', () => {
  it('sem custo cadastrado, o custo da peça fica null e as regras seguem à parte', () => {
    expect(toComposition(null, [costRule({ value: 3.5 })])).toEqual({
      unitCost: null,
      fixedRules: 3.5,
      percentCost: 0,
    });
  });

  it('soma o custo da peça com as regras por unidade', () => {
    const composition = toComposition(32, [
      costRule({ id: 'a', label: 'Embalagem', value: 3.5 }),
      costRule({ id: 'b', label: 'Estampa', value: 8 }),
    ]);

    expect(composition).toEqual({ unitCost: 32, fixedRules: 11.5, percentCost: 0 });
  });

  it('mantém o percentual em PONTOS, não em reais — ele incide sobre a incógnita', () => {
    const composition = toComposition(32, [
      costRule({ id: 'mkt', label: 'Marketing', basis: 'PERCENT_OF_PRICE', value: 8 }),
      costRule({ id: 'roy', label: 'Royalty', basis: 'PERCENT_OF_PRICE', value: 2.5 }),
    ]);

    expect(composition).toEqual({ unitCost: 32, fixedRules: 0, percentCost: 10.5 });
  });

  it('nenhuma regra e nenhum custo é uma composição vazia, não um erro', () => {
    expect(toComposition(null, [])).toEqual({ unitCost: null, fixedRules: 0, percentCost: 0 });
  });
});

describe('parseDiscounts', () => {
  it('sem parâmetro, nenhum desconto', () => {
    expect(parseDiscounts(undefined).size).toBe(0);
    expect(parseDiscounts('').size).toBe(0);
  });

  it('lê um par', () => {
    expect(parseDiscounts('PIX:5').get('PIX')).toBe(5);
  });

  it('lê vários pares, separados por vírgula ou ponto e vírgula', () => {
    const map = parseDiscounts('PIX:5,BOLETO:3;DEBIT_CARD:2');

    expect(map.get('PIX')).toBe(5);
    expect(map.get('BOLETO')).toBe(3);
    expect(map.get('DEBIT_CARD')).toBe(2);
  });

  it('aceita minúsculas e espaços, porque a URL é digitada à mão', () => {
    expect(parseDiscounts(' pix : 5 ').get('PIX')).toBe(5);
  });

  it('aceita decimal com ponto', () => {
    expect(parseDiscounts('PIX:4.5').get('PIX')).toBe(4.5);
  });

  it('descarta o que não é meio de pagamento conhecido', () => {
    expect(parseDiscounts('CRIPTO:5').size).toBe(0);
  });

  it('descarta valor inválido em vez de derrubar a ficha', () => {
    expect(parseDiscounts('PIX:abc').size).toBe(0);
    expect(parseDiscounts('PIX').size).toBe(0);
    expect(parseDiscounts('PIX:-1').size).toBe(0);
  });

  it('descarta 100% ou mais: um desconto assim faria o recebido ser zero', () => {
    expect(parseDiscounts('PIX:100').size).toBe(0);
    expect(parseDiscounts('PIX:150').size).toBe(0);
  });

  it('o último par ganha quando o mesmo método aparece duas vezes', () => {
    expect(parseDiscounts('PIX:5,PIX:8').get('PIX')).toBe(8);
  });
});
