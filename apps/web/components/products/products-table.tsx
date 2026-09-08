import Link from 'next/link';
import { ChevronRight } from 'lucide-react';

import { ProductStatusBadge, StockLevelBadge } from '@/components/shared/status-badge';
import { Badge, badgeVariants } from '@/components/ui/badge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { formatCurrency, formatNumber, formatRelative } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { ProductListItem } from '@/types/api';

import { formatPriceRange } from './product-filter-options';
import { ProductThumbnail } from './product-thumbnail';

const MAX_VISIBLE_CATEGORIES = 2;

/*
 * Column budget. Eight columns at their natural width need more room than the
 * dashboard shell ever hands this table, so the secondary three are revealed by
 * container query — measured against the scroll wrapper, not the viewport (see
 * the `@container/table` note in `ui/table`). The five primary columns cost
 * ~865px and always show; each threshold below sits ~40px above what its column
 * set actually needs, which absorbs the longest price range, status and stock
 * summary the catalogue can produce.
 *
 * None of the hidden columns is table-only: Categorias and Variantes are in the
 * product page's info cards and Atualizado in its header, so a narrow viewport
 * loses a glance, never the data.
 */

/** ~945px of columns once the variant count joins the primary set. */
const VARIANTS_COLUMN = 'hidden @min-[985px]/table:table-cell';
/** ~1030px with the relative timestamp. */
const UPDATED_COLUMN = 'hidden @min-[1070px]/table:table-cell';
/** ~1190px with the category chips, the widest of the three. */
const CATEGORIES_COLUMN = 'hidden @min-[1230px]/table:table-cell';

export function ProductsTable({ products }: { products: ProductListItem[] }) {
  return (
    <Table>
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead className="pr-3 pl-4">Produto</TableHead>
          <TableHead className="px-3">Status</TableHead>
          <TableHead className={cn('px-3', CATEGORIES_COLUMN)}>Categorias</TableHead>
          <TableHead className="px-3 text-right">Preço</TableHead>
          <TableHead className="px-3">Estoque</TableHead>
          <TableHead className={cn('px-3 text-right', VARIANTS_COLUMN)}>Variantes</TableHead>
          <TableHead className={cn('px-3', UPDATED_COLUMN)}>Atualizado</TableHead>
          <TableHead className="w-12 pr-4 pl-3">
            <span className="sr-only">Ações</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {products.map((product) => {
          const extraCategories = product.categories.length - MAX_VISIBLE_CATEGORIES;

          return (
            <TableRow key={product.id} className="group">
              <TableCell className="py-3 pr-3 pl-4">
                <div className="flex items-center gap-3">
                  <ProductThumbnail
                    src={product.imageUrl}
                    alt={product.name}
                    className="size-11"
                  />
                  {/* Capped on the wrapper rather than the link, so the name and
                      the SKU beneath it together contribute a known maximum to
                      the column instead of whatever the longest name happens to
                      be. The tighter cap is what keeps the five primary columns
                      inside a 1024px viewport, where the sidebar leaves the
                      table only ~690px. `title` keeps a truncated name readable
                      on hover. */}
                  <div className="max-w-60 min-w-0 @max-[985px]/table:max-w-40">
                    <Link
                      href={`/products/${product.id}`}
                      title={product.name}
                      className="block truncate font-medium text-foreground underline-offset-4 hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
                    >
                      {product.name}
                    </Link>
                    <span className="tabular block truncate text-xs text-muted-foreground">
                      {product.sku ?? 'Sem SKU'}
                    </span>
                  </div>
                </div>
              </TableCell>

              <TableCell className="px-3 py-3">
                <ProductStatusBadge status={product.status} />
              </TableCell>

              <TableCell className={cn('px-3 py-3', CATEGORIES_COLUMN)}>
                {product.categories.length === 0 ? (
                  <span className="text-muted-foreground">—</span>
                ) : (
                  <div className="flex flex-wrap items-center gap-1">
                    {product.categories.slice(0, MAX_VISIBLE_CATEGORIES).map((category) => (
                      <Badge key={category} variant="secondary" className="font-normal">
                        {category}
                      </Badge>
                    ))}
                    {extraCategories > 0 ? (
                      <span
                        className="text-xs text-muted-foreground"
                        title={product.categories.join(', ')}
                      >
                        +{extraCategories}
                      </span>
                    ) : null}
                  </div>
                )}
              </TableCell>

              <TableCell className="tabular px-3 py-3 text-right">
                {formatPriceRange(product.priceMin, product.priceMax, formatCurrency)}
              </TableCell>

              <TableCell className="px-3 py-3">
                <div className="flex items-center gap-2">
                  <span className="tabular w-10 shrink-0 text-right text-foreground">
                    {formatNumber(product.totalStock)}
                  </span>
                  <ProductStockBadge product={product} />
                </div>
              </TableCell>

              <TableCell
                className={cn(
                  'tabular px-3 py-3 text-right text-muted-foreground',
                  VARIANTS_COLUMN,
                )}
              >
                {formatNumber(product.variantCount)}
              </TableCell>

              <TableCell className={cn('px-3 py-3 text-muted-foreground', UPDATED_COLUMN)}>
                {formatRelative(product.updatedAt)}
              </TableCell>

              <TableCell className="py-3 pr-4 pl-3 text-right">
                <Link
                  href={`/products/${product.id}`}
                  aria-label={`Abrir ${product.name}`}
                  className="inline-flex size-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
                >
                  <ChevronRight className="size-4" />
                </Link>
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}

type StockSummary = {
  variant: 'destructive' | 'warning' | 'outline' | 'success';
  label: string;
  hint: string;
};

/** "1 variação" / "5 variações". */
function variations(count: number): string {
  return `${formatNumber(count)} ${count === 1 ? 'variação' : 'variações'}`;
}

/**
 * The number in this cell is `totalStock`, the sum across every variant, while
 * `lowestStockLevel` is the worst level among them — so rendering the two side
 * by side made a product with one sold-out size read "Sem estoque" next to 141
 * units. Above a single variant the badge therefore counts variations instead
 * of labelling the whole product, and the two can no longer contradict.
 */
function summariseStock(product: ProductListItem): StockSummary {
  const all = variations(product.variantCount);
  const summed = 'O número ao lado é o estoque somado de todas.';

  if (product.outOfStockVariants > 0) {
    const count = product.outOfStockVariants;
    return {
      variant: 'destructive',
      label: `${formatNumber(count)} ${count === 1 ? 'esgotada' : 'esgotadas'}`,
      hint: `${formatNumber(count)} de ${all} sem estoque. ${summed}`,
    };
  }

  if (product.lowStockVariants > 0) {
    return {
      variant: 'warning',
      label: `${formatNumber(product.lowStockVariants)} com estoque baixo`,
      hint: `${formatNumber(product.lowStockVariants)} de ${all} perto de acabar. ${summed}`,
    };
  }

  if (product.totalStock === null) {
    return {
      variant: 'outline',
      label: 'Não controlado',
      hint:
        product.variantCount === 0
          ? 'Este produto não tem variações.'
          : `Nenhuma das ${all} controla estoque.`,
    };
  }

  return {
    variant: 'success',
    label: 'Em estoque',
    hint: `Todas as ${all} com estoque acima do limite. ${summed}`,
  };
}

function ProductStockBadge({ product }: { product: ProductListItem }) {
  // One variant has nothing to aggregate: its level already describes the row.
  if (product.variantCount === 1) {
    return <StockLevelBadge level={product.lowestStockLevel} />;
  }

  const summary = summariseStock(product);

  return (
    <Tooltip>
      <TooltipTrigger
        type="button"
        className={cn(
          badgeVariants({ variant: summary.variant }),
          'cursor-default focus-visible:outline-none',
        )}
      >
        {summary.label}
      </TooltipTrigger>
      <TooltipContent>{summary.hint}</TooltipContent>
    </Tooltip>
  );
}
