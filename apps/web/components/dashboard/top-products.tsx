import Link from 'next/link';
import { ArrowUpRight, PackageSearch } from 'lucide-react';

import { EmptyState } from '@/components/shared/empty-state';
import { Money } from '@/components/shared/money';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { formatNumber } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { TopProduct } from '@/types/api';

interface TopProductsProps {
  products: TopProduct[];
}

/**
 * Ranked by revenue, with a bar behind each row sized against the leader.
 * The bar is what makes the gap between first and fifth legible at a glance —
 * a pie chart of the same numbers would be far harder to read.
 */
export function TopProducts({ products }: TopProductsProps) {
  const leader = products[0]?.revenue ?? 0;

  return (
    <Card className="gap-4">
      <CardHeader>
        <CardTitle>Top produtos</CardTitle>
        <CardDescription>Mais vendidos por faturamento no período</CardDescription>
        <CardAction>
          <Button variant="ghost" size="sm" asChild>
            <Link href="/products">
              Ver produtos
              <ArrowUpRight aria-hidden />
            </Link>
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent className="px-3 pb-2">
        {products.length === 0 ? (
          <EmptyState
            className="border-0 py-10"
            icon={<PackageSearch aria-hidden />}
            title="Nenhum produto vendido"
            description="Nenhum item saiu em pedidos pagos dentro deste período."
          />
        ) : (
          <ol className="space-y-0.5">
            {products.map((product, index) => (
              <li key={`${product.productId ?? 'item'}-${index}`}>
                <ProductRow
                  product={product}
                  rank={index + 1}
                  share={leader > 0 ? (product.revenue / leader) * 100 : 0}
                />
              </li>
            ))}
          </ol>
        )}
      </CardContent>
    </Card>
  );
}

function ProductRow({
  product,
  rank,
  share,
}: {
  product: TopProduct;
  rank: number;
  share: number;
}) {
  const content = (
    <>
      <span
        className="absolute inset-y-0 left-0 rounded-md bg-primary/8"
        style={{ width: `${Math.max(share, 2)}%` }}
        aria-hidden
      />
      <span className="relative tabular w-5 shrink-0 text-xs font-medium text-muted-foreground">
        {rank}
      </span>
      <span className="relative min-w-0 flex-1">
        <span className="block truncate text-sm text-foreground">{product.name}</span>
        <span className="tabular mt-0.5 block text-xs text-muted-foreground">
          {formatNumber(product.unitsSold)} {product.unitsSold === 1 ? 'unidade' : 'unidades'}
          {product.sku ? ` · ${product.sku}` : ''}
        </span>
      </span>
      <Money value={product.revenue} className="relative text-sm font-medium" />
    </>
  );

  const className = cn(
    'relative flex items-center gap-3 overflow-hidden rounded-md px-3 py-2.5 transition-colors',
  );

  if (!product.productId) {
    return <div className={className}>{content}</div>;
  }

  return (
    <Link href={`/products/${product.productId}`} className={cn(className, 'hover:bg-muted/60')}>
      {content}
    </Link>
  );
}
