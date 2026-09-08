import { Injectable } from '@nestjs/common';
import {
  affectsResult,
  cashInMonth,
  recognizedInMonth,
  type ExpenseCategory,
} from '../../domain/finance/expenses';
import { capitalPosition, monthResult } from '../../domain/finance/result';
import { round2 } from '../../domain/pricing/profit';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { PricingService } from '../pricing/pricing.service';
import { StoreScopeService } from '../stores/store-scope.service';
import { CapitalService } from './capital.service';
import { ExpensesService } from './expenses.service';
import type { CostCoverage, FinanceMonthQuery, MonthFinance } from './finance.schemas';
import { currentMonth, monthBounds } from './month';

/**
 * The month's result, assembled rather than recalculated.
 *
 * The sales half already exists: `PricingService.overview` computes receita
 * líquida − CMV − taxa − comissões − ajustes for a period, and this asks it for
 * the month rather than growing a second copy of the profit engine. Everything
 * this file adds is the line below it — the cost of keeping the store standing,
 * which no platform reports and which turns "as vendas deram R$ 4.200 de lucro"
 * into what the month actually did.
 */
@Injectable()
export class ResultService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storeScope: StoreScopeService,
    private readonly pricing: PricingService,
    private readonly expenses: ExpensesService,
    private readonly capital: CapitalService,
  ) {}

  async month(query: FinanceMonthQuery): Promise<MonthFinance> {
    const store = await this.storeScope.resolve(query.storeId);
    const month = query.month ?? currentMonth(store.timezone);
    const bounds = monthBounds(month);

    const [sales, expenses, capitalTotals, shelf] = await Promise.all([
      this.pricing.overview({ range: 'custom', ...bounds, storeId: store.id }),
      this.expenses.loadForEngine(store.id),
      this.capital.totals(store.id),
      this.shelfAtCost(store.id),
    ]);

    let recognized = 0;
    let cashOut = 0;
    const byCategory = new Map<ExpenseCategory, number>();

    for (const expense of expenses) {
      const inResult = recognizedInMonth(expense, month);
      recognized = round2(recognized + inResult);
      cashOut = round2(cashOut + cashInMonth(expense, month));

      const spent = inResult || cashInMonth(expense, month);
      if (spent !== 0) {
        byCategory.set(expense.category, round2((byCategory.get(expense.category) ?? 0) + spent));
      }
    }

    const goodsPurchased = round2(
      expenses
        .filter((expense) => !affectsResult(expense.category))
        .reduce((sum, expense) => sum + cashInMonth(expense, month), 0),
    );

    return {
      month,
      result: monthResult({
        salesProfit: sales.current.netProfit,
        expenses: recognized,
        ownerSalary: store.ownerMonthlySalary === null
          ? null
          : Number(store.ownerMonthlySalary),
      }),
      capital: capitalPosition({
        contributions: capitalTotals.contributions,
        withdrawals: capitalTotals.withdrawals,
        inventoryAtCost: shelf.atCost,
        variantsWithoutCost: shelf.withoutCost,
      }),
      coverage: this.coverage(sales, shelf, goodsPurchased),
      byCategory: [...byCategory.entries()]
        .map(([category, amount]) => ({
          category,
          amount,
          affectsResult: affectsResult(category),
        }))
        .sort((a, b) => b.amount - a.amount),
      // Revenue is what the period's valid orders brought in; the cash view is
      // deliberately NOT called "fluxo de caixa" and promises no reconciliation
      // with a bank statement — nothing in the schema records when money was
      // actually credited (`Order.paidAt` is approval, not settlement).
      cashIn: round2(sales.current.netRevenue),
      cashOut,
    };
  }

  /**
   * Stock valued at COST, and the pieces that could not be valued.
   *
   * Pieces without a cost are COUNTED, never valued at the selling price:
   * doing that would credit margin nobody has earned yet and make the store
   * look like it creates money by holding shirts.
   */
  private async shelfAtCost(
    storeId: string,
  ): Promise<{ atCost: number; withoutCost: number; total: number }> {
    const [valued, withoutCost, total] = await Promise.all([
      this.prisma.productVariant.findMany({
        where: {
          product: { storeId },
          costPrice: { not: null },
          stock: { gt: 0 },
        },
        select: { stock: true, costPrice: true },
      }),
      this.prisma.productVariant.count({
        where: { product: { storeId }, costPrice: null },
      }),
      this.prisma.productVariant.count({ where: { product: { storeId } } }),
    ]);

    const atCost = valued.reduce(
      (sum, row) => sum + (row.stock ?? 0) * Number(row.costPrice),
      0,
    );

    return { atCost: round2(atCost), withoutCost, total };
  }

  private coverage(
    sales: Awaited<ReturnType<PricingService['overview']>>,
    shelf: { withoutCost: number; total: number },
    goodsPurchased: number,
  ): CostCoverage {
    return {
      status: sales.current.costCoverage,
      ordersConsidered: sales.ordersConsidered,
      ordersMissingCost: sales.ordersMissingCost,
      variantsWithoutCost: shelf.withoutCost,
      variantsTotal: shelf.total,
      goodsPurchased,
      cogsRecorded: round2(sales.current.cogs),
    };
  }
}
