import { capitalPosition, monthResult } from './result';

describe('monthResult', () => {
  it('takes the month spend and the owner salary off the sales profit', () => {
    const result = monthResult({
      salesProfit: 7688,
      expenses: 2033.9,
      ownerSalary: 1500,
    });

    expect(result.result).toBe(4154.1);
  });

  /**
   * A negative month is an answer, not an error. The whole reason the screen
   * exists is that a beginner reinvests everything, and a red number that says
   * where the money went is more useful than a green one that hides it.
   */
  it('reports a loss as a loss', () => {
    const result = monthResult({ salesProfit: 400, expenses: 1900, ownerSalary: 0 });

    expect(result.result).toBe(-1500);
    expect(result.isLoss).toBe(true);
  });

  /**
   * With the salary unset, the result silently prices the owner's own work at
   * zero — and the pricing screen then answers "quanto cobrar" on a margin that
   * does not exist. The number is still shown; it is shown WITH the warning.
   */
  it('flags that the owner is working for free when no salary is set', () => {
    const result = monthResult({ salesProfit: 1500, expenses: 0, ownerSalary: null });

    expect(result.result).toBe(1500);
    expect(result.ownerSalary).toBe(0);
    expect(result.ownerSalaryMissing).toBe(true);
  });

  it('does not flag a salary that was deliberately set to zero', () => {
    const result = monthResult({ salesProfit: 1500, expenses: 0, ownerSalary: 0 });

    expect(result.ownerSalaryMissing).toBe(false);
  });
});

describe('capitalPosition', () => {
  /**
   * Three numbers that are deliberately NOT added up.
   *
   * "A loja já se pagou" as accumulated profit against accumulated contribution
   * compares competência with caixa, and answers "sim" with every cent of that
   * profit sitting on a shelf and nothing back in the owner's pocket. Each of
   * these can be checked against something real — a bank statement, or the
   * shelf — and none of them promises to reconcile with the others.
   */
  it('keeps what went in, what came out and what is still stock separate', () => {
    const position = capitalPosition({
      contributions: 3000,
      withdrawals: 450,
      inventoryAtCost: 1820,
      variantsWithoutCost: 12,
    });

    expect(position).toMatchObject({
      contributions: 3000,
      withdrawals: 450,
      inventoryAtCost: 1820,
      variantsWithoutCost: 12,
    });
  });

  it('says how much of the owner money has come back, and nothing more', () => {
    const position = capitalPosition({
      contributions: 3000,
      withdrawals: 450,
      inventoryAtCost: 1820,
      variantsWithoutCost: 0,
    });

    expect(position.stillIn).toBe(2550);
  });

  /**
   * Pieces with no cost registered are counted, never valued. Valuing them at
   * the selling price would credit margin that has not been earned and make the
   * store look like it creates money by holding stock.
   */
  it('counts the pieces it cannot value instead of guessing them', () => {
    const position = capitalPosition({
      contributions: 0,
      withdrawals: 0,
      inventoryAtCost: 0,
      variantsWithoutCost: 401,
    });

    expect(position.inventoryAtCost).toBe(0);
    expect(position.variantsWithoutCost).toBe(401);
    expect(position.inventoryIsPartial).toBe(true);
  });

  it('is not partial when every piece has a cost', () => {
    const position = capitalPosition({
      contributions: 0,
      withdrawals: 0,
      inventoryAtCost: 900,
      variantsWithoutCost: 0,
    });

    expect(position.inventoryIsPartial).toBe(false);
  });
});
