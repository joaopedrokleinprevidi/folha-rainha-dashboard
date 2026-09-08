'use server';

import { revalidatePath } from 'next/cache';

import { ApiRequestError, apiFetch } from '@/lib/api';
import type { BulkCommissionStatusResult, CommissionStatus } from '@/types/api';

export type PayoutResult =
  | { ok: true; updated: number }
  | { ok: false; message: string };

const GENERIC_ERROR = 'Não foi possível registrar o pagamento. Tente novamente.';

/** A 401 makes `apiFetch` redirect, and Next signals redirects by throwing. */
function isRedirectError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'digest' in error &&
    typeof (error as { digest?: unknown }).digest === 'string' &&
    (error as { digest: string }).digest.startsWith('NEXT_REDIRECT')
  );
}

function toMessage(error: unknown): string {
  if (error instanceof ApiRequestError) {
    return error.body?.details?.[0]?.message ?? error.body?.message ?? GENERIC_ERROR;
  }
  return GENERIC_ERROR;
}

/** Everything the store still owes: accrued and not settled. */
const OWED_STATUSES: CommissionStatus[] = ['PENDING', 'APPROVED'];

function settle(
  partnerId: string,
  period: string,
  from: CommissionStatus,
): Promise<BulkCommissionStatusResult> {
  return apiFetch<BulkCommissionStatusResult>('/commissions/bulk-status', {
    method: 'POST',
    body: { partnerId, period, from, to: 'PAID' },
  });
}

/**
 * Settles a partner's whole month — the single payout gesture, used both by the
 * payout sheet and by the "por mês" table on the partner's page, so "pagar
 * setembro" means exactly the same thing in both places.
 *
 * Two calls because the API moves one status at a time, and both PENDING and
 * APPROVED are money still owed. Each call only touches entries still in its
 * source status, so a double click settles nothing twice and a retry after a
 * partial failure finishes the job instead of paying again.
 */
export async function markPeriodPaid(
  partnerId: string,
  period: string,
): Promise<PayoutResult> {
  let updated = 0;

  try {
    for (const from of OWED_STATUSES) {
      const result = await settle(partnerId, period, from);
      updated += result.updated;
    }
  } catch (error) {
    if (isRedirectError(error)) throw error;
    return { ok: false, message: toMessage(error) };
  }

  revalidatePath('/partners');
  revalidatePath('/partners/payouts');
  revalidatePath(`/partners/${partnerId}`);
  return { ok: true, updated };
}
