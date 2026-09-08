import Image from 'next/image';

import logoFolhaRainha from '@/public/brand/logo-folha-rainha.png';
import { cn } from '@/lib/utils';

/**
 * The store's real logo: a painted leaf under a gold crown.
 *
 * Two properties of the source file shape the markup here, and both are the
 * reason this lives in one component instead of being inlined at each call
 * site:
 *
 * 1. The artwork is dark green on transparency, and every place the brand
 *    appears is a forest-green panel — the leaf edges and the handwritten
 *    wordmark inside the logo all but vanish against it. So it sits on a warm
 *    paper plate. The colour is fixed rather than a theme token because the
 *    panel behind it is dark in both light and dark mode.
 * 2. The mark occupies the top ~72% of a 905x1280 canvas. `object-cover` plus
 *    an object-position pulled up to 18% crops that padding away and centres
 *    the artwork in a square, instead of letterboxing it above a band of
 *    empty canvas.
 *
 * The image is decorative: it is always rendered beside the "Folha Rainha"
 * wordmark, so alt text would only make a screen reader say the name twice.
 */
export function BrandMark({
  className,
  priority = false,
}: {
  className?: string;
  /** Set on the login page, where the mark is the first thing painted. */
  priority?: boolean;
}) {
  return (
    <span
      className={cn(
        'flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-[oklch(0.97_0.012_85)] p-1',
        className,
      )}
    >
      <Image
        src={logoFolhaRainha}
        alt=""
        width={181}
        height={256}
        priority={priority}
        className="size-full object-cover object-[50%_18%]"
      />
    </span>
  );
}
