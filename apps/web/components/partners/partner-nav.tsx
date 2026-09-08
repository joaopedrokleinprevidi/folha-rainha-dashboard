'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Ticket, Users, Wallet } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

import { cn } from '@/lib/utils';

interface NavTab {
  href: string;
  label: string;
  icon: LucideIcon;
}

const TABS: NavTab[] = [
  { href: '/partners', label: 'Parceiros', icon: Users },
  { href: '/partners/coupons', label: 'Cupons', icon: Ticket },
  { href: '/partners/payouts', label: 'Pagamentos', icon: Wallet },
];

/**
 * The longest matching href wins, so /partners/<id> keeps "Parceiros" lit while
 * /partners/coupons lights its own tab. A partner id can never collide with the
 * two static segments — Next matches those first.
 */
function activeHref(pathname: string): string {
  const matches = TABS.filter(
    (tab) => pathname === tab.href || pathname.startsWith(`${tab.href}/`),
  ).sort((a, b) => b.href.length - a.href.length);
  return matches[0]?.href ?? TABS[0].href;
}

/**
 * Three routes dressed as tabs. They are links rather than a Tabs primitive
 * because each one is its own page: the URL is shareable, the back button works
 * and each screen keeps its own loading state.
 *
 * `print:hidden` — the payout sheet goes to the accountant, and navigation is
 * not part of the document.
 */
export function PartnerNav({ className }: { className?: string }) {
  const pathname = usePathname();
  const active = activeHref(pathname);

  return (
    <div className={cn('scrollbar-thin -mx-1 overflow-x-auto px-1 print:hidden', className)}>
      <nav
        aria-label="Seções de parceiros"
        className="inline-flex h-9 w-max items-center justify-center rounded-lg bg-muted p-[3px] text-muted-foreground"
      >
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const isActive = tab.href === active;

          return (
            <Link
              key={tab.href}
              href={tab.href}
              aria-current={isActive ? 'page' : undefined}
              className={cn(
                'inline-flex h-[calc(100%-1px)] items-center justify-center gap-1.5 rounded-md border border-transparent px-3 py-1 text-sm font-medium whitespace-nowrap transition-[color,box-shadow] focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none',
                isActive
                  ? 'bg-card text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <Icon className="size-4 shrink-0" aria-hidden />
              {tab.label}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
