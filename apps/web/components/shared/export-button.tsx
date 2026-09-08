'use client';

import { useSearchParams } from 'next/navigation';
import { Download } from 'lucide-react';

import {
  EXPORT_FILTER_PARAMS,
  type ExportResource,
} from '@/components/operations/operations-options';
import { Button } from '@/components/ui/button';

/** What each sheet is called in Portuguese, for the accessible name. */
const RESOURCE_LABELS: Record<ExportResource, string> = {
  orders: 'os pedidos',
  products: 'os produtos',
  customers: 'os clientes',
  inventory: 'o estoque',
  commissions: 'as comissões',
};

interface ExportButtonProps {
  /** Which sheet to render. Names the API route and the file. */
  resource: ExportResource;
  /** Defaults to "Exportar CSV"; shorten it where the toolbar is tight. */
  label?: string;
  className?: string;
}

/**
 * "Me manda em Excel."
 *
 * Points at `/api/export/:resource`, the Route Handler that adds the session
 * token — the API is on another domain and the cookie is httpOnly, so the
 * browser cannot ask it for a file directly.
 *
 * The link carries the filters currently in the URL, so what downloads is what
 * is on screen rather than the whole table. Each sheet declares which filters
 * its query understands (`EXPORT_FILTER_PARAMS`); the rest stay behind, and the
 * handler applies the same allowlist again on the way out.
 *
 * It is a real `<a>`, not a fetch: the response carries
 * `Content-Disposition: attachment`, so the browser saves it without leaving
 * the page — no blob to build, no filename to invent, nothing held in memory.
 */
export function ExportButton({ resource, label = 'Exportar CSV', className }: ExportButtonProps) {
  const searchParams = useSearchParams();

  const forwarded = new URLSearchParams();
  for (const key of ['storeId', ...EXPORT_FILTER_PARAMS[resource]]) {
    const value = searchParams.get(key)?.trim();
    if (value) forwarded.set(key, value);
  }

  const query = forwarded.toString();

  return (
    <Button variant="outline" size="sm" className={className} asChild>
      <a
        href={`/api/export/${resource}${query ? `?${query}` : ''}`}
        aria-label={`Exportar ${RESOURCE_LABELS[resource]} em CSV`}
      >
        <Download aria-hidden />
        {label}
      </a>
    </Button>
  );
}
