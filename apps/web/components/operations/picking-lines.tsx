'use client';

import * as React from 'react';

import { pickingLineKey } from '@/components/operations/operations-options';
import { ProductThumbnail } from '@/components/products/product-thumbnail';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { formatNumber } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { PickingListLine } from '@/types/api';

interface PickingLinesProps {
  lines: PickingListLine[];
  totalUnits: number;
  /** Changes whenever the window changes, which empties the ticked boxes. */
  batchKey: string;
}

/**
 * The list you walk the shelves with.
 *
 * Ticking a line is deliberately local state and nothing else: nobody wants a
 * network round trip between picking one product and picking the next, and a
 * half-picked batch is not a fact worth persisting — it is finished within the
 * hour, or the window moves on. Changing the window empties the boxes, because
 * the ticks belonged to a batch that is no longer on screen.
 *
 * Rows are tall on purpose. This screen is read from a phone held in one hand
 * while the other hand is holding a garment.
 */
export function PickingLines({ lines, totalUnits, batchKey }: PickingLinesProps) {
  const [picked, setPicked] = React.useState<ReadonlySet<string>>(() => new Set<string>());

  const [appliedBatch, setAppliedBatch] = React.useState(batchKey);
  if (appliedBatch !== batchKey) {
    setAppliedBatch(batchKey);
    setPicked(new Set<string>());
  }

  const fieldId = React.useId();

  function toggle(key: string) {
    setPicked((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  const pickedCount = lines.reduce(
    (count, line) => (picked.has(pickingLineKey(line)) ? count + 1 : count),
    0,
  );

  return (
    <Card data-picking-panel>
      <CardHeader>
        <CardTitle>Separar</CardTitle>
        <CardDescription>
          {formatNumber(totalUnits)} {totalUnits === 1 ? 'unidade' : 'unidades'} ·{' '}
          {formatNumber(lines.length)} {lines.length === 1 ? 'linha' : 'linhas'}
        </CardDescription>
        <CardAction>
          <div className="flex items-center gap-2">
            <span className="tabular text-xs text-muted-foreground">
              {formatNumber(pickedCount)} de {formatNumber(lines.length)}
            </span>
            {pickedCount > 0 ? (
              <Button
                data-picking-no-print
                variant="ghost"
                size="sm"
                onClick={() => setPicked(new Set<string>())}
              >
                Limpar
              </Button>
            ) : null}
          </div>
        </CardAction>
      </CardHeader>

      <CardContent className="px-0">
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="w-12 pr-0 pl-4">
                <span className="sr-only">Separado</span>
              </TableHead>
              <TableHead className="px-3">Produto</TableHead>
              <TableHead className="hidden px-3 @min-[720px]/table:table-cell">SKU</TableHead>
              <TableHead className="px-3 text-right">Qtd.</TableHead>
              <TableHead className="pr-4 pl-3">Pedidos</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {lines.map((line) => {
              const key = pickingLineKey(line);
              const id = `${fieldId}-${key}`;
              const done = picked.has(key);

              return (
                <TableRow
                  key={key}
                  data-picking-row
                  className={cn(done && 'bg-muted/50')}
                >
                  <TableCell className="py-4 pr-0 pl-4">
                    <input
                      id={id}
                      type="checkbox"
                      checked={done}
                      onChange={() => toggle(key)}
                      aria-label={`Marcar ${line.name} como separado`}
                      className="size-5 shrink-0 cursor-pointer accent-primary focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
                    />
                  </TableCell>

                  <TableCell className="px-3 py-4">
                    <label htmlFor={id} className="flex cursor-pointer items-center gap-3">
                      <ProductThumbnail src={line.imageUrl} alt={line.name} />
                      <span className="max-w-64 min-w-0">
                        <span
                          className={cn(
                            'block truncate font-medium text-foreground',
                            done && 'text-muted-foreground line-through',
                          )}
                          title={line.name}
                        >
                          {line.name}
                        </span>
                        {line.variantName ? (
                          <span
                            className={cn(
                              'block truncate text-xs text-muted-foreground',
                              done && 'line-through',
                            )}
                          >
                            {line.variantName}
                          </span>
                        ) : null}
                        <span className="tabular block truncate text-xs text-muted-foreground @min-[720px]/table:hidden">
                          {line.sku ?? 'sem SKU'}
                        </span>
                      </span>
                    </label>
                  </TableCell>

                  <TableCell className="tabular hidden px-3 py-4 text-muted-foreground @min-[720px]/table:table-cell">
                    <span className="block max-w-44 truncate" title={line.sku ?? undefined}>
                      {line.sku ?? '—'}
                    </span>
                  </TableCell>

                  <TableCell className="px-3 py-4 text-right">
                    <span
                      className={cn(
                        'tabular font-display text-xl leading-none',
                        done ? 'text-muted-foreground' : 'text-foreground',
                      )}
                    >
                      {formatNumber(line.quantity)}
                    </span>
                  </TableCell>

                  <TableCell className="max-w-56 px-3 py-4 pr-4 whitespace-normal">
                    <span className="flex flex-wrap gap-1">
                      {line.orderNumbers.map((number) => (
                        <span
                          key={number}
                          className="tabular rounded-md bg-secondary px-1.5 py-0.5 text-xs text-secondary-foreground"
                        >
                          #{formatNumber(number)}
                        </span>
                      ))}
                    </span>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}
