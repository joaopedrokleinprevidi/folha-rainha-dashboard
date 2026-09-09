'use client';

import * as React from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Search, X } from 'lucide-react';

import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

interface SearchInputProps {
  placeholder?: string;
  /** The searchParam this field owns. Defaults to `search`. */
  paramName?: string;
  className?: string;
}

const DEBOUNCE_MS = 350;

export function SearchInput({
  placeholder = 'Buscar...',
  paramName = 'search',
  className,
}: SearchInputProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const current = searchParams.get(paramName) ?? '';
  const [value, setValue] = React.useState(current);

  // Keep the field honest when the URL changes from the outside (back/forward,
  // a cleared filter), without fighting the user while they type.
  //
  // Realinhado DURANTE o render, e nao num efeito: um setValue dentro de efeito
  // faz o React renderizar duas vezes por mudanca de URL, e e o que a regra
  // react-hooks/set-state-in-effect aponta. Guardar o ultimo valor visto e
  // comparar e o mesmo que o editor de custos faz.
  const [seen, setSeen] = React.useState(current);
  if (seen !== current) {
    setSeen(current);
    setValue(current);
  }

  React.useEffect(() => {
    if (value === current) return;

    const timeout = setTimeout(() => {
      const params = new URLSearchParams(searchParams.toString());
      if (value) {
        params.set(paramName, value);
      } else {
        params.delete(paramName);
      }
      // A new search always starts from the first page.
      params.delete('page');
      const query = params.toString();
      router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
    }, DEBOUNCE_MS);

    return () => clearTimeout(timeout);
  }, [value, current, paramName, pathname, router, searchParams]);

  return (
    <div className={cn('relative w-full sm:max-w-xs', className)}>
      <Search
        className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
        aria-hidden
      />
      <Input
        type="search"
        value={value}
        onChange={(event) => setValue(event.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        className="pr-9 pl-9 [&::-webkit-search-cancel-button]:hidden"
      />
      {value ? (
        <button
          type="button"
          onClick={() => setValue('')}
          className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
          aria-label="Limpar busca"
        >
          <X className="size-4" />
        </button>
      ) : null}
    </div>
  );
}
