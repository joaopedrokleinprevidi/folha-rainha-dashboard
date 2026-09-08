import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { z } from 'zod';
import { ZodValidationPipe } from '../../infrastructure/http/zod-validation.pipe';
import { CapitalService } from './capital.service';
import { ExpensesService } from './expenses.service';
import {
  createCapitalBody,
  createExpenseBody,
  financeMonthQuery,
  updateExpenseBody,
  type CapitalMovementDto,
  type CreateCapitalBody,
  type CreateExpenseBody,
  type ExpenseDto,
  type FinanceMonthQuery,
  type MonthFinance,
  type UpdateExpenseBody,
} from './finance.schemas';
import { ResultService } from './result.service';

const storeScopeQuery = z.object({ storeId: z.string().min(1).optional() });
type StoreScopeQuery = z.infer<typeof storeScopeQuery>;

/**
 * Money the platform never sees: what the store spent, what the owner moved in
 * and out, and the two numbers those produce.
 */
@Controller('finance')
export class FinanceController {
  constructor(
    private readonly result: ResultService,
    private readonly expenses: ExpensesService,
    private readonly capital: CapitalService,
  ) {}

  @Get('result')
  month(
    @Query(new ZodValidationPipe(financeMonthQuery)) query: FinanceMonthQuery,
  ): Promise<MonthFinance> {
    return this.result.month(query);
  }

  @Get('expenses')
  listExpenses(
    @Query(new ZodValidationPipe(financeMonthQuery)) query: FinanceMonthQuery,
  ): Promise<ExpenseDto[]> {
    return this.expenses.list(query);
  }

  /** Returns every row created — a purchase split into instalments makes N. */
  @Post('expenses')
  createExpense(
    @Body(new ZodValidationPipe(createExpenseBody)) body: CreateExpenseBody,
  ): Promise<ExpenseDto[]> {
    return this.expenses.create(body);
  }

  @Patch('expenses/:id')
  updateExpense(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateExpenseBody)) body: UpdateExpenseBody,
  ): Promise<ExpenseDto> {
    return this.expenses.update(id, body);
  }

  @Delete('expenses/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  removeExpense(
    @Param('id') id: string,
    @Query(new ZodValidationPipe(storeScopeQuery)) query: StoreScopeQuery,
  ): Promise<void> {
    return this.expenses.remove(id, query.storeId);
  }

  @Get('capital')
  listCapital(
    @Query(new ZodValidationPipe(storeScopeQuery)) query: StoreScopeQuery,
  ): Promise<CapitalMovementDto[]> {
    return this.capital.list(query.storeId);
  }

  @Post('capital')
  createCapital(
    @Body(new ZodValidationPipe(createCapitalBody)) body: CreateCapitalBody,
  ): Promise<CapitalMovementDto> {
    return this.capital.create(body);
  }

  @Delete('capital/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  removeCapital(
    @Param('id') id: string,
    @Query(new ZodValidationPipe(storeScopeQuery)) query: StoreScopeQuery,
  ): Promise<void> {
    return this.capital.remove(id, query.storeId);
  }
}
