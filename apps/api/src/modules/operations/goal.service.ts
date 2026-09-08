import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { resolveDateRange } from '../analytics/date-range';
import { StoreScopeService } from '../stores/store-scope.service';
import {
  money,
  revenueOrderFilter,
  toNumber,
  todayInTimezone,
  type GoalProgress,
  type StoreScopeQuery,
} from './operations.schemas';

/**
 * The month's target, and whether the store is keeping up with it.
 *
 *   realizado    = faturamento dos pedidos válidos no mês corrente
 *   esperado até hoje = meta × dias decorridos ÷ dias do mês
 *   projeção     = realizado ÷ dias decorridos × dias do mês
 *   no ritmo     = realizado ≥ esperado até hoje
 *
 * The pace is straight-line on purpose. A seasonality curve would be more
 * flattering some weeks and more brutal in others, and the owner cannot check
 * it by hand — this one is two numbers and a division, and today counts as
 * elapsed, so on the last day of the month "esperado" is exactly the goal.
 *
 * The month is the CALENDAR month in the store's timezone, taken from the same
 * `resolveDateRange` every other screen buckets revenue by, so the dashboard
 * header and the analytics page can never disagree about what "este mês" is.
 *
 * With no goal configured every derived field is null. A dashboard that invents
 * a target teaches the owner to distrust the one number they set themselves.
 */
@Injectable()
export class GoalService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storeScope: StoreScopeService,
  ) {}

  async progress(query: StoreScopeQuery): Promise<GoalProgress> {
    const store = await this.storeScope.resolve(query.storeId);
    const now = new Date();
    const month = resolveDateRange({ range: 'month' }, store.timezone, now);

    const revenue = await this.prisma.order.aggregate({
      where: {
        storeId: store.id,
        ...revenueOrderFilter,
        placedAt: { gte: month.start, lt: month.end },
      },
      _sum: { total: true },
    });

    const achieved = money(toNumber(revenue._sum.total));
    const { daysElapsed, daysInMonth } = monthPosition(store.timezone, now);
    const goal = resolveGoal(store.monthlyRevenueGoal);

    if (goal === null) {
      return {
        goal: null,
        achieved,
        percent: null,
        expectedByNow: null,
        daysElapsed,
        daysInMonth,
        projected: null,
        onTrack: null,
      };
    }

    const expectedByNow = money((goal * daysElapsed) / daysInMonth);

    return {
      goal,
      achieved,
      percent: money((achieved / goal) * 100),
      expectedByNow,
      daysElapsed,
      daysInMonth,
      projected: money((achieved / daysElapsed) * daysInMonth),
      // Compared against the rounded figure the screen prints, so the badge and
      // the number under it can never tell two different stories.
      onTrack: achieved >= expectedByNow,
    };
  }
}

// --- Pure helpers ----------------------------------------------------------

/** Zero is not a target, it is an empty field; both mean "no goal set". */
function resolveGoal(value: Prisma.Decimal | null): number | null {
  if (value === null) return null;
  const goal = money(toNumber(value));
  return goal > 0 ? goal : null;
}

/**
 * Where today sits inside the local month. `daysElapsed` includes today — the
 * day being lived is the day being sold — so it is never zero and the
 * projection has nothing to divide by zero.
 */
function monthPosition(
  timezone: string | null,
  now: Date,
): { daysElapsed: number; daysInMonth: number } {
  const [year, month, day] = todayInTimezone(timezone, now).split('-').map(Number);

  return {
    daysElapsed: day,
    // Day zero of the following month is the last day of this one.
    daysInMonth: new Date(Date.UTC(year, month, 0)).getUTCDate(),
  };
}
