import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { Expense, Prisma } from '@prisma/client';
import {
  affectsResult,
  cashInMonth,
  recognizedInMonth,
  shiftMonth,
  type MonthKey,
  type RecognizableExpense,
} from '../../domain/finance/expenses';
import { round2 } from '../../domain/pricing/profit';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { StoreScopeService } from '../stores/store-scope.service';
import type {
  CreateExpenseBody,
  ExpenseDto,
  FinanceMonthQuery,
  UpdateExpenseBody,
} from './finance.schemas';
import { currentMonth, monthToDate, toMonthKey } from './month';

/**
 * What the store spent, and which of it the month has to carry.
 *
 * Two things this service deliberately does NOT do:
 *
 * 1. It never decides whether a spend reduces the result. That is a locked
 *    property of the category (`affectsResult`), because asking the operator
 *    would be asking for a bookkeeping call they cannot get right — and getting
 *    it wrong counts the same money twice.
 * 2. It never edits the value of a recurring expense in place. Raising a
 *    subscription CLOSES the old row and opens a new one, so a month that
 *    already closed keeps the number it closed with.
 */
@Injectable()
export class ExpensesService {
  private readonly logger = new Logger(ExpensesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storeScope: StoreScopeService,
  ) {}

  async list(query: FinanceMonthQuery): Promise<ExpenseDto[]> {
    const store = await this.storeScope.resolve(query.storeId);
    const month = query.month ?? currentMonth(store.timezone);
    const rows = await this.loadAll(store.id);

    return rows
      .map((row) => this.toDto(row, month))
      .filter((dto) => dto.recognizedThisMonth !== 0 || dto.cashThisMonth !== 0)
      .sort((a, b) => b.amount - a.amount);
  }

  /** Every expense of the store, as the pure domain wants to see them. */
  async loadForEngine(storeId: string): Promise<RecognizableExpense[]> {
    return (await this.loadAll(storeId)).map(toRecognizable);
  }

  async create(body: CreateExpenseBody): Promise<ExpenseDto[]> {
    const store = await this.storeScope.resolve(body.storeId);
    const month = body.competenceMonth ?? currentMonth(store.timezone);

    const rows = body.installments
      ? this.splitIntoInstallments(store.id, body, month)
      : [this.singleRow(store.id, body, month)];

    const created = await this.prisma.$transaction(
      rows.map((data) => this.prisma.expense.create({ data })),
    );

    this.logger.log(
      `Gasto "${body.description}" registrado (${created.length} lançamento(s), ${body.category}).`,
    );

    return created.map((row) => this.toDto(row, month));
  }

  async update(id: string, body: UpdateExpenseBody): Promise<ExpenseDto> {
    const store = await this.storeScope.resolve(body.storeId);
    const existing = await this.prisma.expense.findFirst({
      where: { id, storeId: store.id },
    });
    if (!existing) throw new NotFoundException('Gasto não encontrado.');

    const data: Prisma.ExpenseUpdateInput = {};
    if (body.description !== undefined) data.description = body.description;
    if (body.category !== undefined) data.category = body.category;
    if (body.amount !== undefined) data.amount = body.amount;
    if (body.notes !== undefined) data.notes = body.notes;
    if (body.endsOn !== undefined) {
      data.endsOn = body.endsOn ? monthToDate(body.endsOn) : null;
    }
    if (body.paidOn !== undefined) {
      data.paidOn = body.paidOn ? monthToDate(body.paidOn) : null;
    }

    const updated = await this.prisma.expense.update({ where: { id }, data });
    return this.toDto(updated, currentMonth(store.timezone));
  }

  async remove(id: string, storeId?: string): Promise<void> {
    const store = await this.storeScope.resolve(storeId);
    const existing = await this.prisma.expense.findFirst({
      where: { id, storeId: store.id },
      select: { id: true, installmentGroup: true },
    });
    if (!existing) throw new NotFoundException('Gasto não encontrado.');

    // Deleting one instalment of a purchase would leave a bill that no longer
    // adds up to anything, so the whole schedule goes together.
    if (existing.installmentGroup) {
      await this.prisma.expense.deleteMany({
        where: { storeId: store.id, installmentGroup: existing.installmentGroup },
      });
      return;
    }

    await this.prisma.expense.delete({ where: { id: existing.id } });
  }

  // --- Internals -----------------------------------------------------------

  /**
   * Every row for the store, filtered in memory afterwards.
   *
   * A month's spend depends on `recognitionMonths` and on an open-ended window,
   * neither of which a WHERE clause expresses without duplicating the domain
   * rule in SQL. At this scale — a store types a handful of expenses a month —
   * reading them all and letting the pure functions decide is both cheaper to
   * reason about and impossible to get out of sync with the tests.
   */
  private loadAll(storeId: string): Promise<Expense[]> {
    return this.prisma.expense.findMany({
      where: { storeId },
      orderBy: [{ competenceMonth: 'desc' }, { createdAt: 'desc' }],
    });
  }

  private singleRow(
    storeId: string,
    body: CreateExpenseBody,
    month: MonthKey,
  ): Prisma.ExpenseCreateInput {
    const recurring = body.recurrence === 'MONTHLY';

    return {
      store: { connect: { id: storeId } },
      description: body.description,
      category: body.category,
      amount: body.amount,
      recurrence: body.recurrence,
      competenceMonth: recurring ? null : monthToDate(month),
      startsOn: recurring ? monthToDate(body.startsOn ?? month) : null,
      endsOn: recurring && body.endsOn ? monthToDate(body.endsOn) : null,
      recognitionMonths: recurring ? 1 : body.recognitionMonths,
      paidOn: body.paidOn === null ? null : monthToDate(body.paidOn ?? month),
      notes: body.notes ?? null,
    };
  }

  /**
   * One row per instalment, each with its own month.
   *
   * Materialised rather than computed so an instalment can be brought forward,
   * delayed or paid at a different value without touching the others — and so
   * "faltam 8 de 12" is a COUNT rather than arithmetic that has to be trusted.
   * The leftover cents land on the LAST instalment, so the parts add up to the
   * purchase.
   */
  private splitIntoInstallments(
    storeId: string,
    body: CreateExpenseBody,
    month: MonthKey,
  ): Prisma.ExpenseCreateInput[] {
    const count = body.installments as number;
    const group = `${storeId}-${month}-${body.description}`.slice(0, 180);
    const share = round2(body.amount / count);

    return Array.from({ length: count }, (_unused, index) => ({
      store: { connect: { id: storeId } },
      description: `${body.description} (${index + 1}/${count})`,
      category: body.category,
      amount: index < count - 1 ? share : round2(body.amount - share * (count - 1)),
      recurrence: 'ONE_OFF' as const,
      competenceMonth: monthToDate(shiftMonth(month, index)),
      startsOn: null,
      endsOn: null,
      recognitionMonths: 1,
      // Only what has actually been paid carries a date; the rest are due.
      paidOn: index === 0 && body.paidOn !== null ? monthToDate(month) : null,
      installmentGroup: group,
      installmentIndex: index + 1,
      installmentCount: count,
      notes: body.notes ?? null,
    }));
  }

  private toDto(row: Expense, month: MonthKey): ExpenseDto {
    const recognizable = toRecognizable(row);

    return {
      id: row.id,
      description: row.description,
      category: row.category,
      amount: recognizable.amount,
      recurrence: row.recurrence,
      competenceMonth: toMonthKey(row.competenceMonth),
      startsOn: toMonthKey(row.startsOn),
      endsOn: toMonthKey(row.endsOn),
      recognitionMonths: row.recognitionMonths,
      paidOn: toMonthKey(row.paidOn),
      installmentIndex: row.installmentIndex,
      installmentCount: row.installmentCount,
      source: row.source,
      notes: row.notes,
      recognizedThisMonth: recognizedInMonth(recognizable, month),
      cashThisMonth: cashInMonth(recognizable, month),
      affectsResult: affectsResult(row.category),
    };
  }
}

export function toRecognizable(row: Expense): RecognizableExpense {
  return {
    amount: Number(row.amount),
    category: row.category,
    recurrence: row.recurrence,
    competenceMonth: toMonthKey(row.competenceMonth),
    startsOn: toMonthKey(row.startsOn),
    endsOn: toMonthKey(row.endsOn),
    recognitionMonths: row.recognitionMonths,
    paidOn: toMonthKey(row.paidOn),
  };
}
