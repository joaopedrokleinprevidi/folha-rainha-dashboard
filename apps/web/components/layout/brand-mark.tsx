import Image from 'next/image';

import logoFolhaRainha from '@/public/brand/logo-folha-rainha.png';
import { cn } from '@/lib/utils';

/**
 * The store's real logo: three painted leaves under a gold crown, with the
 * name written by hand across the bottom right.
 *
 * Rendered on transparency, with no plate behind it. The leaves and the crown
 * carry enough luminance to hold up against the forest-green panels the mark
 * sits on; the handwritten wordmark is the darkest part, so a soft drop shadow
 * lifts it off the background instead of a solid backing that would show as a
 * pale rectangle around the logo.
 *
 * The artwork fills roughly the top three quarters of a 905x1280 canvas.
 * `object-cover` with the vertical position pulled to 8% frames the whole mark
 * — leaves, crown and wordmark — inside a square, instead of letterboxing it
 * above a band of empty canvas.
 *
 * The image is decorative: it always appears beside the "Folha Rainha"
 * wordmark set in type, so alt text would only make a screen reader say the
 * name twice.
 */
export function BrandMark({
  className,
  priority = false,
}: {
  className?: string;
  /** Set where the mark is the first thing painted, as on the login page. */
  priority?: boolean;
}) {
  return (
    <span className={cn('flex size-12 shrink-0 items-center justify-center', className)}>
      <Image
        src={logoFolhaRainha}
        alt=""
        width={362}
        height={512}
        priority={priority}
        className="size-full object-cover object-[50%_8%] drop-shadow-[0_1px_2px_rgba(0,0,0,0.45)]"
      />
    </span>
  );
}
