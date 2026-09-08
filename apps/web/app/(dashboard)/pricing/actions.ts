'use server';

import { revalidatePath } from 'next/cache';

/**
 * Writes for the pricing panel itself.
 *
 * The overview is read-only — every number on it is produced by the profit
 * engine from data edited on /pricing/costs, /pricing/fees and the order
 * screens. The one thing the screen can do to itself is throw away the
 * rendered output and ask the API again.
 */

export interface PricingActionResult {
  ok: boolean;
  message: string;
}

/** Drops the cached render of all three pricing screens. */
export async function refreshPricing(): Promise<PricingActionResult> {
  try {
    revalidatePath('/pricing');
    revalidatePath('/pricing/costs');
    revalidatePath('/pricing/fees');
  } catch {
    return { ok: false, message: 'Não foi possível recalcular agora. Tente novamente.' };
  }

  return { ok: true, message: 'Números recalculados.' };
}
