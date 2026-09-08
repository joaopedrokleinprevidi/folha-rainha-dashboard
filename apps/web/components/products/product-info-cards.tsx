import type { ReactNode } from 'react';

import { Money } from '@/components/shared/money';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { formatDate, formatNumber } from '@/lib/format';
import type { ProductDetail } from '@/types/api';

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 py-2.5 first:pt-0 last:pb-0">
      <dt className="shrink-0 text-sm text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-right text-sm text-foreground">{children}</dd>
    </div>
  );
}

const EMPTY = <span className="text-muted-foreground">—</span>;

export function ProductSummaryCard({ product }: { product: ProductDetail }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Resumo</CardTitle>
      </CardHeader>
      <CardContent>
        <dl className="divide-y">
          <Row label="SKU">
            {product.sku ? <span className="tabular">{product.sku}</span> : EMPTY}
          </Row>
          <Row label="Marca">{product.brand ?? EMPTY}</Row>
          <Row label="Categorias">
            {product.categories.length === 0 ? (
              EMPTY
            ) : (
              <div className="flex flex-wrap justify-end gap-1">
                {product.categories.map((category) => (
                  <Badge key={category} variant="secondary" className="font-normal">
                    {category}
                  </Badge>
                ))}
              </div>
            )}
          </Row>
          <Row label="Tags">
            {product.tags.length === 0 ? (
              EMPTY
            ) : (
              <div className="flex flex-wrap justify-end gap-1">
                {product.tags.map((tag) => (
                  <Badge key={tag} variant="outline" className="font-normal">
                    {tag}
                  </Badge>
                ))}
              </div>
            )}
          </Row>
          <Row label="Criado">
            <span className="tabular">
              {formatDate(product.externalCreatedAt ?? product.createdAt)}
            </span>
          </Row>
          <Row label="Atualizado">
            <span className="tabular">
              {formatDate(product.externalUpdatedAt ?? product.updatedAt)}
            </span>
          </Row>
        </dl>
      </CardContent>
    </Card>
  );
}

export function ProductPerformanceCard({
  performance,
}: {
  performance: ProductDetail['performance'];
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Desempenho</CardTitle>
      </CardHeader>
      <CardContent className="grid grid-cols-2 gap-4">
        <div>
          <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
            Unidades vendidas
          </p>
          <p className="tabular mt-1.5 font-display text-2xl leading-none text-foreground">
            {formatNumber(performance.unitsSold)}
          </p>
        </div>
        <div>
          <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
            Faturamento gerado
          </p>
          <p className="mt-1.5 font-display text-2xl leading-none text-foreground">
            <Money value={performance.revenue} />
          </p>
        </div>
      </CardContent>
    </Card>
  );
}
