'use client';

import { useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';

import { refreshPricing } from '@/app/(dashboard)/pricing/actions';
import { Button } from '@/components/ui/button';

/**
 * Recomputes the panel against the current data.
 *
 * Costs, fee rules and adjustments are all edited elsewhere — sometimes in
 * another tab — so the owner needs one obvious way to ask "and now?" without
 * hunting for the browser's reload button.
 */
export function RefreshButton() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function handleClick() {
    startTransition(async () => {
      const result = await refreshPricing();
      if (!result.ok) {
        toast.error(result.message);
        return;
      }
      router.refresh();
      toast.success('Números recalculados.');
    });
  }

  return (
    <Button variant="outline" size="sm" onClick={handleClick} disabled={pending}>
      {pending ? <Loader2 className="animate-spin" aria-hidden /> : <RefreshCw aria-hidden />}
      Atualizar
    </Button>
  );
}
