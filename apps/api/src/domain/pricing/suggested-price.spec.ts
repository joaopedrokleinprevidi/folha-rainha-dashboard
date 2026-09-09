import {
  marginAt,
  suggestPrice,
  type PriceComposition,
  type PriceScenario,
} from './suggested-price';

function composition(overrides: Partial<PriceComposition> = {}): PriceComposition {
  return { unitCost: 20, fixedRules: 8.2, percentCost: 8, ...overrides };
}

function scenario(overrides: Partial<PriceScenario> = {}): PriceScenario {
  return {
    label: 'Pix',
    discountPercent: 0,
    feePercent: 0,
    feeFixed: 0,
    commissionPercent: 0,
    ...overrides,
  };
}

describe('marginAt — o que sobra de um preço', () => {
  it('desconta o custo fixo e devolve a margem sobre o que a loja recebeu', () => {
    const result = marginAt(100, composition({ unitCost: 40, fixedRules: 0, percentCost: 0 }), scenario());

    expect(result.received).toBe(100);
    expect(result.net).toBe(60);
    expect(result.marginPercent).toBe(60);
  });

  /** A porcentagem incide sobre a venda, não sobre o custo. */
  it('cobra um custo percentual em cima do valor da venda', () => {
    const result = marginAt(100, composition({ unitCost: 40, fixedRules: 0, percentCost: 10 }), scenario());

    expect(result.percentCost).toBe(10);
    expect(result.net).toBe(50);
  });

  /**
   * O desconto de Pix sai do que o cliente paga, então a loja nunca chega a
   * receber esse valor — e a taxa do adquirente incide sobre o que entrou, não
   * sobre a etiqueta.
   */
  it('reduz o recebido pelo desconto antes de qualquer taxa', () => {
    const result = marginAt(
      100,
      composition({ unitCost: 0, fixedRules: 0, percentCost: 0 }),
      scenario({ discountPercent: 5, feePercent: 10 }),
    );

    expect(result.discount).toBe(5);
    expect(result.received).toBe(95);
    expect(result.fee).toBe(9.5);
    expect(result.net).toBe(85.5);
  });

  it('soma a parte fixa da taxa do adquirente', () => {
    const result = marginAt(
      100,
      composition({ unitCost: 0, fixedRules: 0, percentCost: 0 }),
      scenario({ feePercent: 1, feeFixed: 0.4 }),
    );

    expect(result.fee).toBe(1.4);
  });

  it('desconta a comissão do parceiro sobre o que entrou', () => {
    const result = marginAt(
      100,
      composition({ unitCost: 0, fixedRules: 0, percentCost: 0 }),
      scenario({ commissionPercent: 10 }),
    );

    expect(result.commission).toBe(10);
    expect(result.net).toBe(90);
  });

  it('mostra prejuízo como prejuízo', () => {
    const result = marginAt(30, composition({ unitCost: 40, fixedRules: 0, percentCost: 0 }), scenario());

    expect(result.net).toBe(-10);
    expect(result.marginPercent).toBeLessThan(0);
  });

  it('não divide por zero quando a venda não rendeu nada', () => {
    const result = marginAt(0, composition({ unitCost: 10, fixedRules: 0, percentCost: 0 }), scenario());

    expect(result.marginPercent).toBeNull();
  });
});

describe('suggestPrice — quanto cobrar', () => {
  /**
   * A armadilha clássica: preço = custo × (1 + margem) devolve MARKUP, não
   * margem. Com R$ 40 de custo e "60%", isso daria R$ 64 — e a margem real
   * seria 37,5%, não 60%.
   */
  it('resolve a margem de verdade, não o markup', () => {
    const price = suggestPrice(composition({ unitCost: 40, fixedRules: 0, percentCost: 0 }), scenario(), 60);

    expect(price).toBe(100);
    expect(marginAt(price as number, composition({ unitCost: 40, fixedRules: 0, percentCost: 0 }), scenario())
      .marginPercent).toBe(60);
  });

  /**
   * A circularidade: taxa e marketing incidem sobre o preço, que é justamente
   * a incógnita. Resolver iterativamente ou ignorar dá número errado.
   */
  it('fecha a conta mesmo com custos percentuais em cima do preço', () => {
    const comp = composition({ unitCost: 28.2, fixedRules: 0, percentCost: 8 });
    const scn = scenario({ feePercent: 0.99 });

    const price = suggestPrice(comp, scn, 60) as number;
    const check = marginAt(price, comp, scn);

    expect(check.marginPercent).toBeCloseTo(60, 6);
  });

  it('devolve o preço de etiqueta, já compensando o desconto que será dado', () => {
    const comp = composition({ unitCost: 47.5, fixedRules: 0, percentCost: 0 });
    const scn = scenario({ discountPercent: 5 });

    const price = suggestPrice(comp, scn, 50) as number;

    // A loja precisa receber 95; a etiqueta tem que ser 100.
    expect(price).toBe(100);
    expect(marginAt(price, comp, scn).received).toBe(95);
  });

  /**
   * Se as porcentagens somam 100% ou mais, não existe preço: cada real a mais
   * na etiqueta é integralmente consumido. Um número devolvido aqui seria
   * absurdo, e um número absurdo numa tela de preço vira decisão errada.
   */
  it('avisa que não existe preço possível em vez de cuspir um absurdo', () => {
    const impossible = suggestPrice(
      composition({ unitCost: 40, fixedRules: 0, percentCost: 50 }),
      scenario({ feePercent: 10, commissionPercent: 10 }),
      40,
    );

    expect(impossible).toBeNull();
  });

  it('também é impossível quando a margem pedida sozinha estoura', () => {
    expect(suggestPrice(composition(), scenario(), 100)).toBeNull();
  });

  it('sem custo cadastrado não inventa preço', () => {
    expect(suggestPrice(composition({ unitCost: 0, fixedRules: 0, percentCost: 0 }), scenario(), 60)).toBeNull();
  });
});

describe('sem custo da peça cadastrado', () => {
  // O custo em branco nao e zero: e "nao sei". Uma peca sem custo com uma
  // unica regra de embalagem de R$ 2,80 devolvia preco sugerido de R$ 7,18 e
  // margem de 95,9% — numeros que o painel imprimia ao lado do proprio aviso
  // dizendo que sem custo nao existe preco a sugerir.
  it('nao sugere preco, mesmo havendo regras por unidade', () => {
    const semCusto = composition({ unitCost: null, fixedRules: 2.8, percentCost: 0 });

    expect(suggestPrice(semCusto, scenario(), 60)).toBeNull();
  });

  it('nao sugere preco nem quando a taxa fixa do cenario existe', () => {
    const semCusto = composition({ unitCost: null, fixedRules: 0, percentCost: 0 });

    expect(suggestPrice(semCusto, scenario({ feeFixed: 0.49 }), 60)).toBeNull();
  });

  it('nao devolve margem: o que sobra e desconhecido, nao 95,9%', () => {
    const outcome = marginAt(89.9, composition({ unitCost: null, fixedRules: 2.8 }), scenario());

    expect(outcome.marginPercent).toBeNull();
    expect(outcome.costKnown).toBe(false);
  });

  it('com o custo cadastrado, volta a responder', () => {
    const comCusto = composition({ unitCost: 40, fixedRules: 2.8, percentCost: 0 });
    const outcome = marginAt(89.9, comCusto, scenario());

    expect(outcome.costKnown).toBe(true);
    expect(outcome.fixedCost).toBe(42.8);
    expect(outcome.marginPercent).toBe(52.39);
  });
});
