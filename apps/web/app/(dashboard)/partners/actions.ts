'use server';

import { revalidatePath } from 'next/cache';

import { ApiRequestError, apiFetch } from '@/lib/api';
import type { PartnerDetail, PartnerInput } from '@/types/api';

export type ActionResult = { ok: true } | { ok: false; message: string };
export type CreatePartnerResult = { ok: true; id: string } | { ok: false; message: string };

const GENERIC_ERROR = 'Não foi possível salvar o parceiro. Tente novamente.';

/**
 * `apiFetch` calls `redirect('/login')` on a 401, and Next signals a redirect
 * by throwing. Swallowing it would turn an expired session into a silent
 * "erro ao salvar", so it is rethrown untouched.
 */
function isRedirectError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'digest' in error &&
    typeof (error as { digest?: unknown }).digest === 'string' &&
    (error as { digest: string }).digest.startsWith('NEXT_REDIRECT')
  );
}

function toMessage(error: unknown, fallback: string): string {
  if (error instanceof ApiRequestError) {
    return error.body?.details?.[0]?.message ?? error.body?.message ?? fallback;
  }
  return fallback;
}

/** Every partner number feeds the list, the payout sheet and the coupon page. */
function revalidatePartner(id?: string): void {
  revalidatePath('/partners');
  revalidatePath('/partners/coupons');
  revalidatePath('/partners/payouts');
  if (id) revalidatePath(`/partners/${id}`);
}

export async function createPartner(input: PartnerInput): Promise<CreatePartnerResult> {
  let partner: PartnerDetail;

  try {
    partner = await apiFetch<PartnerDetail>('/partners', { method: 'POST', body: input });
  } catch (error) {
    if (isRedirectError(error)) throw error;
    return { ok: false, message: toMessage(error, GENERIC_ERROR) };
  }

  revalidatePartner(partner.id);
  return { ok: true, id: partner.id };
}

export async function updatePartner(
  id: string,
  input: Partial<PartnerInput>,
): Promise<ActionResult> {
  try {
    await apiFetch<PartnerDetail>(`/partners/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: input,
    });
  } catch (error) {
    if (isRedirectError(error)) throw error;
    return { ok: false, message: toMessage(error, GENERIC_ERROR) };
  }

  revalidatePartner(id);
  return { ok: true };
}

/**
 * The API answers 409 when the partner already has comissões pagas: money that
 * left the account has to keep something explaining it. That message is written
 * for the operator, so it is surfaced verbatim instead of a generic failure.
 */
export async function deletePartner(id: string): Promise<ActionResult> {
  try {
    await apiFetch<void>(`/partners/${encodeURIComponent(id)}`, { method: 'DELETE' });
  } catch (error) {
    if (isRedirectError(error)) throw error;
    return {
      ok: false,
      message: toMessage(error, 'Não foi possível excluir o parceiro. Tente novamente.'),
    };
  }

  revalidatePartner(id);
  return { ok: true };
}
