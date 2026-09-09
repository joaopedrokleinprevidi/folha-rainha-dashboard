import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft, Boxes, TriangleAlert } from 'lucide-react';

import { ProductEditForm } from '@/components/products/product-edit-form';
import { ProductGallery } from '@/components/products/product-gallery';
import {
  ProductPerformanceCard,
  ProductSummaryCard,
} from '@/components/products/product-info-cards';
import { ProductVariantsTable } from '@/components/products/product-variants-table';
import { formatPriceRange } from '@/components/products/product-filter-options';
import { EmptyState } from '@/components/shared/empty-state';
import { PageHeader } from '@/components/shared/page-header';
import { ProductStatusBadge } from '@/components/shared/status-badge';
import { Button } from '@/components/ui/button';
import { ApiRequestError, apiFetchOrNull } from '@/lib/api';
import { formatCurrency } from '@/lib/format';
import type { ProductDetail } from '@/types/api';

interface ProductPageProps {
  params: Promise<{ id: string }>;
}

function getProduct(id: string): Promise<ProductDetail | null> {
  return apiFetchOrNull<ProductDetail>(`/products/${encodeURIComponent(id)}`);
}

export async function generateMetadata({ params }: ProductPageProps): Promise<Metadata> {
  const { id } = await params;

  try {
    const product = await getProduct(id);
    return { title: product ? product.name : 'Produto não encontrado' };
  } catch (error) {
    // A failing API still renders a page (the error state below), so the tab
    // falls back to a static title instead of taking the whole route down.
    // Anything that is not an API failure — a 401 redirect, above all — has to
    // keep propagating.
    if (!(error instanceof ApiRequestError)) throw error;
    return { title: 'Produto' };
  }
}

export default async function ProductDetailPage({ params }: ProductPageProps) {
  const { id } = await params;

  let product: ProductDetail | null = null;
  let loadError: string | null = null;

  try {
    // Same call as generateMetadata: React dedupes it within the render, so
    // the title and the page body cost one request between them.
    product = await getProduct(id);
  } catch (error) {
    if (!(error instanceof ApiRequestError)) throw error;
    loadError = error.body?.message ?? 'Não foi possível carregar este produto.';
  }

  if (loadError) {
    return (
      <>
        <BackLink />
        <EmptyState
          icon={<TriangleAlert />}
          title="Não foi possível carregar este produto"
          description={loadError}
          action={
            <Button variant="outline" asChild>
              <Link href="/products">Voltar para produtos</Link>
            </Button>
          }
        />
      </>
    );
  }

  if (!product) notFound();

  const gallery =
    product.images.length > 0 ? product.images : product.imageUrl ? [product.imageUrl] : [];

  return (
    <>
      <BackLink />

      <PageHeader
        title={product.name}
        description={`${formatPriceRange(product.priceMin, product.priceMax, formatCurrency)} · ${
          product.sku ?? 'Sem SKU'
        }`}
      >
        <ProductStatusBadge status={product.status} />
        <Button variant="outline" size="sm" asChild>
          <Link href={`/inventory?search=${encodeURIComponent(product.name)}`}>
            <Boxes />
            Ajustar estoque
          </Link>
        </Button>
      </PageHeader>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
        <div className="space-y-6">
          <ProductGallery images={gallery} alt={product.name} />
          <ProductEditForm
            productId={product.id}
            name={product.name}
            description={product.description}
            status={product.status}
          />
        </div>

        <div className="space-y-6">
          <ProductSummaryCard product={product} />
          <ProductPerformanceCard performance={product.performance} />
        </div>
      </div>

      <div className="mt-6">
        <ProductVariantsTable
          productId={product.id}
          productName={product.name}
          variants={product.variants}
        />
      </div>
    </>
  );
}

function BackLink() {
  return (
    <Link
      href="/products"
      className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
    >
      <ArrowLeft className="size-4" aria-hidden />
      Produtos
    </Link>
  );
}
