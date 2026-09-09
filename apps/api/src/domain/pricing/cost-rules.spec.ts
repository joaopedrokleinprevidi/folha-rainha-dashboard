import {
  computeRuleCosts,
  resolveCostRules,
  type CostRule,
  type RuleTarget,
} from './cost-rules';

function rule(overrides: Partial<CostRule> = {}): CostRule {
  return {
    id: 'r1',
    label: 'Embalagem',
    scope: 'STORE',
    categoryName: null,
    productId: null,
    variantId: null,
    basis: 'PER_UNIT',
    value: 1,
    startsOn: null,
    endsOn: null,
    priority: 0,
    isActive: true,
    paymentMethods: [],
    channels: [],
    ...overrides,
  };
}

const CANECA: RuleTarget = {
  categories: ['Canecas', 'Coloridas'],
  productId: 'p1',
  variantId: 'v1',
};

const ON = new Date('2026-09-08T00:00:00Z');

describe('resolveCostRules — which rules apply', () => {
  it('matches a store-wide rule to anything', () => {
    expect(resolveCostRules([rule()], CANECA, ON)).toHaveLength(1);
  });

  it('matches a category rule when the product carries that category', () => {
    const packaging = rule({ scope: 'CATEGORY', categoryName: 'Canecas' });
    const shirts = rule({ id: 'r2', scope: 'CATEGORY', categoryName: 'Camisetas' });

    expect(resolveCostRules([packaging, shirts], CANECA, ON).map((r) => r.id)).toEqual([
      'r1',
    ]);
  });

  it('ignores a rule aimed at another product or variant', () => {
    const other = rule({ scope: 'PRODUCT', productId: 'p2' });
    const otherVariant = rule({ id: 'r2', scope: 'VARIANT', variantId: 'v2' });

    expect(resolveCostRules([other, otherVariant], CANECA, ON)).toHaveLength(0);
  });

  it('ignores a rule that is switched off', () => {
    expect(resolveCostRules([rule({ isActive: false })], CANECA, ON)).toHaveLength(0);
  });
});

describe('resolveCostRules — the validity window', () => {
  /**
   * Raising a cost closes the old rule and opens a new one, so a month that
   * already closed keeps the number it closed with. Editing the value in place
   * would rewrite the past — the same reason expenses use a window.
   */
  it('uses the rule that was in force on the day of the sale', () => {
    const old = rule({ id: 'old', value: 3.5, endsOn: new Date('2026-09-30') });
    const raised = rule({ id: 'new', value: 4.2, startsOn: new Date('2026-10-01') });
    const rules = [old, raised];

    expect(resolveCostRules(rules, CANECA, new Date('2026-09-08'))[0].id).toBe('old');
    expect(resolveCostRules(rules, CANECA, new Date('2026-10-08'))[0].id).toBe('new');
  });

  it('treats an open end as still applying', () => {
    const open = rule({ startsOn: new Date('2026-01-01'), endsOn: null });

    expect(resolveCostRules([open], CANECA, new Date('2030-01-01'))).toHaveLength(1);
  });
});

describe('resolveCostRules — specificity, per label', () => {
  /**
   * Rules with DIFFERENT names are different costs and must add up: packaging
   * and printing are both real, both paid. Rules with the SAME name are the
   * same cost declared at different levels, and there the narrowest wins —
   * otherwise "embalagem, loja inteira" and "embalagem, canecas" would both
   * charge for the same box and nothing in the total would look wrong.
   */
  it('adds rules that carry different names', () => {
    const packaging = rule({ id: 'pack', label: 'Embalagem' });
    const printing = rule({ id: 'print', label: 'Estampa', value: 7 });

    const resolved = resolveCostRules([packaging, printing], CANECA, ON);

    expect(resolved.map((r) => r.id).sort()).toEqual(['pack', 'print']);
  });

  it('keeps only the narrowest rule of a given name', () => {
    const storeWide = rule({ id: 'store', label: 'Embalagem', value: 1 });
    const forMugs = rule({
      id: 'mugs',
      label: 'Embalagem',
      scope: 'CATEGORY',
      categoryName: 'Canecas',
      value: 3.5,
    });

    const resolved = resolveCostRules([storeWide, forMugs], CANECA, ON);

    expect(resolved).toHaveLength(1);
    expect(resolved[0].id).toBe('mugs');
  });

  it('lets a variant rule beat a product rule of the same name', () => {
    const forProduct = rule({ id: 'prod', scope: 'PRODUCT', productId: 'p1' });
    const forVariant = rule({ id: 'var', scope: 'VARIANT', variantId: 'v1' });

    expect(resolveCostRules([forProduct, forVariant], CANECA, ON)[0].id).toBe('var');
  });

  /** Two categories can both match — a mug is "Canecas" AND "Coloridas". */
  it('breaks a tie inside one scope by priority', () => {
    const low = rule({ id: 'low', scope: 'CATEGORY', categoryName: 'Canecas', priority: 0 });
    const high = rule({
      id: 'high',
      scope: 'CATEGORY',
      categoryName: 'Coloridas',
      priority: 5,
    });

    expect(resolveCostRules([low, high], CANECA, ON)[0].id).toBe('high');
  });
});

describe('resolveCostRules — condições de venda', () => {
  /**
   * Um custo pode existir só em certas vendas: a taxa de embalagem para
   * envio não vale no balcão, e um brinde de campanha só vale no Pix. Uma
   * regra sem condição vale sempre — é o caso comum e não pode exigir
   * preenchimento.
   */
  it('aplica uma regra sem condição a qualquer venda', () => {
    const sempre = rule({ paymentMethods: [], channels: [] });

    expect(
      resolveCostRules([sempre], CANECA, ON, { paymentMethod: 'PIX', channel: 'ONLINE_STORE' }),
    ).toHaveLength(1);
  });

  it('aplica a regra só no meio de pagamento que ela nomeia', () => {
    const soPix = rule({ paymentMethods: ['PIX'] });

    expect(
      resolveCostRules([soPix], CANECA, ON, { paymentMethod: 'PIX', channel: null }),
    ).toHaveLength(1);
    expect(
      resolveCostRules([soPix], CANECA, ON, { paymentMethod: 'CREDIT_CARD', channel: null }),
    ).toHaveLength(0);
  });

  it('aplica a regra só no canal que ela nomeia', () => {
    const soBalcao = rule({ channels: ['IN_PERSON'] });

    expect(
      resolveCostRules([soBalcao], CANECA, ON, { paymentMethod: null, channel: 'IN_PERSON' }),
    ).toHaveLength(1);
    expect(
      resolveCostRules([soBalcao], CANECA, ON, { paymentMethod: null, channel: 'INSTAGRAM' }),
    ).toHaveLength(0);
  });

  it('exige as duas condições quando a regra declara as duas', () => {
    const soPixNoBalcao = rule({ paymentMethods: ['PIX'], channels: ['IN_PERSON'] });

    expect(
      resolveCostRules([soPixNoBalcao], CANECA, ON, {
        paymentMethod: 'PIX',
        channel: 'IN_PERSON',
      }),
    ).toHaveLength(1);
    expect(
      resolveCostRules([soPixNoBalcao], CANECA, ON, {
        paymentMethod: 'PIX',
        channel: 'ONLINE_STORE',
      }),
    ).toHaveLength(0);
  });

  /**
   * Um pedido sincronizado não tem canal — nenhuma plataforma reporta um. Uma
   * regra condicionada a canal não pode se aplicar por acidente a ele.
   */
  it('não aplica uma regra condicionada quando a venda não diz a condição', () => {
    const soPix = rule({ paymentMethods: ['PIX'] });

    expect(
      resolveCostRules([soPix], CANECA, ON, { paymentMethod: null, channel: null }),
    ).toHaveLength(0);
  });

  /** Sem contexto de venda — a tela de simulação — as condicionais ficam de fora. */
  it('ignora regras condicionadas quando não há venda para avaliar', () => {
    const sempre = rule({ id: 'a' });
    const soPix = rule({ id: 'b', label: 'Brinde', paymentMethods: ['PIX'] });

    expect(resolveCostRules([sempre, soPix], CANECA, ON).map((r) => r.id)).toEqual(['a']);
  });
});

describe('computeRuleCosts', () => {
  it('charges a fixed rule once per unit sold', () => {
    const packaging = rule({ label: 'Embalagem', basis: 'PER_UNIT', value: 3.5 });

    const costs = computeRuleCosts([packaging], 89.9, 3);

    expect(costs.total).toBe(10.5);
    expect(costs.lines).toEqual([{ label: 'Embalagem', amount: 10.5 }]);
  });

  it('charges a percentage against the price of every unit', () => {
    const royalty = rule({ label: 'Royalty', basis: 'PERCENT_OF_PRICE', value: 8 });

    expect(computeRuleCosts([royalty], 100, 2).total).toBe(16);
  });

  it('adds the different costs and keeps each one nameable', () => {
    const packaging = rule({ id: 'a', label: 'Embalagem', value: 3.5 });
    const printing = rule({ id: 'b', label: 'Estampa', value: 7 });

    const costs = computeRuleCosts([packaging, printing], 89.9, 1);

    expect(costs.total).toBe(10.5);
    expect(costs.lines.map((line) => line.label).sort()).toEqual([
      'Embalagem',
      'Estampa',
    ]);
  });

  it('costs nothing when no rule applies', () => {
    expect(computeRuleCosts([], 89.9, 3)).toEqual({ total: 0, lines: [] });
  });
});
