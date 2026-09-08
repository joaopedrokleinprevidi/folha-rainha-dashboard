'use client';

import * as React from 'react';
import { Package } from 'lucide-react';

import { cn } from '@/lib/utils';

interface ProductGalleryProps {
  images: string[];
  alt: string;
}

/** Large preview plus a thumbnail strip. Falls back to the placeholder tile. */
export function ProductGallery({ images, alt }: ProductGalleryProps) {
  const [active, setActive] = React.useState(0);
  const current = images[active] ?? images[0] ?? null;

  return (
    <div className="space-y-3">
      <div className="flex aspect-[4/3] w-full items-center justify-center overflow-hidden rounded-xl border bg-muted">
        {current ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={current}
            alt={alt}
            className="size-full object-contain"
            decoding="async"
          />
        ) : (
          <div className="flex flex-col items-center gap-2 text-muted-foreground">
            <Package className="size-8" aria-hidden />
            <span className="text-xs">Sem imagem cadastrada</span>
          </div>
        )}
      </div>

      {images.length > 1 ? (
        <div className="scrollbar-thin flex gap-2 overflow-x-auto pb-1">
          {images.map((image, index) => (
            <button
              key={`${image}-${index}`}
              type="button"
              onClick={() => setActive(index)}
              aria-label={`Ver imagem ${index + 1} de ${images.length}`}
              aria-current={index === active}
              className={cn(
                'size-16 shrink-0 overflow-hidden rounded-lg border bg-muted transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none',
                index === active ? 'border-primary' : 'border-border hover:border-foreground/30',
              )}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={image}
                alt=""
                loading="lazy"
                decoding="async"
                className="size-full object-cover"
              />
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
