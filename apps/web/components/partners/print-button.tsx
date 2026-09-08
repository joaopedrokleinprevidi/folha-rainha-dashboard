'use client';

import { Printer } from 'lucide-react';

import { Button } from '@/components/ui/button';

/**
 * Opens the browser's print dialog. The sheet is styled for paper — navigation
 * and the payout buttons are `print:hidden` — so what comes out is the document
 * the accountant receives.
 */
export function PrintButton({ label = 'Imprimir' }: { label?: string }) {
  return (
    <Button variant="outline" onClick={() => window.print()} className="print:hidden">
      <Printer aria-hidden />
      {label}
    </Button>
  );
}
