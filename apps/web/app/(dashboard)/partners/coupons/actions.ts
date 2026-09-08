'use server';

import { revalidatePath } from 'next/cache';

import { ApiRequestError, apiFetch } from '@/lib/api';
import type { CouponDto, CouponInput } from '@/types/api';

export type ActionResult = { ok: true } | { ok: false; message: string };

const GENERIC_ERROR = 'Não foi possível salvar o cupom. Tente novamente.';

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

/**
 * Writes the three coupon fields that belong to us: quem é o parceiro, sobre o
 * que a comissão é calculada e a que percentual. The coupon itself — código,
 * valor, validade — is created on the loja and only ever read here.
 *
 * The API rewrites the coupon's ledger after the save, so every screen that
 * shows a commission has to be revalidated: the partner's own page has the
 * proof rows, and the payout sheet has the month's total.
 */
export async function updateCouponCommission(
  couponId: string,
  input: CouponInput,
  /** Partner shown on the row before the edit, so their page refreshes too. */
  previousPartnerId?: string | null,
): Promise<ActionResult> {
  try {
    await apiFetch<CouponDto>(`/coupons/${encodeURIComponent(couponId)}`, {
      method: 'PATCH',
      body: input,
    });
  } catch (error) {
    if (isRedirectError(error)) throw error;
    return { ok: false, message: toMessage(error) };
  }

  revalidatePath('/partners');
  revalidatePath('/partners/coupons');
  revalidatePath('/partners/payouts');
  for (const id of new Set([previousPartnerId, input.partnerId])) {
    if (id) revalidatePath(`/partners/${id}`);
  }
  return { ok: true };
}
