import { Package } from 'lucide-react';

import { cn } from '@/lib/utils';

interface ProductThumbnailProps {
  src: string | null;
  alt: string;
  className?: string;
  iconClassName?: string;
}

/**
 * Product imagery comes from the source platform's CDN, which is not in
 * `next.config.ts` — so this stays a plain `<img>` rather than `next/image`.
 * A missing image renders the same square tile, never a broken frame.
 */
export function ProductThumbnail({ src, alt, className, iconClassName }: ProductThumbnailProps) {
  if (!src) {
    return (
      <span
        className={cn(
          'flex size-10 shrink-0 items-center justify-center rounded-lg border border-dashed border-border bg-muted text-muted-foreground',
          className,
        )}
        aria-hidden
      >
        <Package className={cn('size-4', iconClassName)} />
      </span>
    );
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={alt}
      loading="lazy"
      decoding="async"
      className={cn('size-10 shrink-0 rounded-lg border bg-muted object-cover', className)}
    />
  );
}
