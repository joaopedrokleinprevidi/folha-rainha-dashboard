'use client';

import * as React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import {
  Boxes,
  Calculator,
  Coins,
  ClipboardList,
  Handshake,
  Hourglass,
  LayoutDashboard,
  type LucideIcon,
  Menu,
  Package,
  PackagePlus,
  ReceiptText,
  Settings,
  ShoppingBag,
  UserMinus,
  Users,
  X,
} from 'lucide-react';

import { BrandMark } from '@/components/layout/brand-mark';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogDescription,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { cn } from '@/lib/utils';

interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
}

interface NavSection {
  label: string;
  items: NavItem[];
}

/**
 * The rail, grouped.
 *
 * A flat list stopped working at eleven destinations: the eye has to scan the
 * whole thing to find one screen. The sections are the store's own mental
 * model — what sold, what is on the shelf, what it earned, what ships today —
 * so a screen is found by asking "which part of the day is this?" rather than
 * by reading every label.
 */
const NAV_SECTIONS: NavSection[] = [
  {
    label: 'Visão geral',
    items: [{ href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard }],
  },
  {
    label: 'Vendas',
    items: [
      { href: '/orders', label: 'Pedidos', icon: ShoppingBag },
      { href: '/sales', label: 'Lançamentos', icon: ReceiptText },
      { href: '/customers', label: 'Clientes', icon: Users },
      { href: '/lapsed-customers', label: 'Clientes que sumiram', icon: UserMinus },
    ],
  },
  {
    label: 'Catálogo',
    items: [
      { href: '/products', label: 'Produtos', icon: Package },
      { href: '/inventory', label: 'Estoque', icon: Boxes },
      { href: '/restock', label: 'Reposição', icon: PackagePlus },
      { href: '/dead-stock', label: 'Estoque parado', icon: Hourglass },
    ],
  },
  {
    label: 'Dinheiro',
    items: [
      { href: '/finance', label: 'Resultado do mês', icon: Coins },
      { href: '/pricing', label: 'Precificação', icon: Calculator },
      { href: '/partners', label: 'Parceiros', icon: Handshake },
    ],
  },
  {
    label: 'Operação',
    items: [{ href: '/picking', label: 'Separação', icon: ClipboardList }],
  },
];

const SECONDARY_NAV: NavItem[] = [
  { href: '/settings', label: 'Configurações', icon: Settings },
];

function isActive(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

function SidebarBrand() {
  return (
    <Link
      href="/dashboard"
      className="flex items-center gap-3 px-5 py-5 focus-visible:ring-[3px] focus-visible:ring-accent/40 focus-visible:outline-none"
    >
      <BrandMark className="size-14" />
      <span className="min-w-0">
        <span className="block truncate font-display text-[17px] leading-tight text-sidebar-foreground">
          Folha Rainha
        </span>
        <span className="block text-[10px] tracking-[0.16em] text-sidebar-muted uppercase">
          Gestão &amp; Analytics
        </span>
      </span>
    </Link>
  );
}

function NavLink({ item, onNavigate }: { item: NavItem; onNavigate?: () => void }) {
  const pathname = usePathname();
  const active = isActive(pathname, item.href);
  const Icon = item.icon;

  return (
    <Link
      href={item.href}
      onClick={onNavigate}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'relative flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors focus-visible:ring-[3px] focus-visible:ring-accent/40 focus-visible:outline-none',
        active
          ? 'bg-sidebar-accent font-medium text-sidebar-foreground'
          : 'text-sidebar-muted hover:bg-sidebar-accent/60 hover:text-sidebar-foreground',
      )}
    >
      {active ? (
        <span
          className="absolute inset-y-1.5 left-0 w-0.5 rounded-full bg-accent"
          aria-hidden
        />
      ) : null}
      <Icon className={cn('size-4 shrink-0', active && 'text-accent')} />
      <span className="truncate">{item.label}</span>
    </Link>
  );
}

function SidebarContent({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <div className="flex h-full min-h-0 flex-col">
      <SidebarBrand />
      {/* `min-h-0` plus `overflow-y-auto` is what lets eleven destinations and a
          short viewport coexist: the nav scrolls, the brand and the footer do
          not move. */}
      <nav
        className="scrollbar-thin flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-3 pb-4"
        aria-label="Navegação principal"
      >
        {NAV_SECTIONS.map((section) => (
          <section key={section.label} aria-label={section.label} className="space-y-1">
            <p className="px-3 pb-0.5 text-[10px] font-medium tracking-[0.14em] text-sidebar-muted/80 uppercase">
              {section.label}
            </p>
            {section.items.map((item) => (
              <NavLink key={item.href} item={item} onNavigate={onNavigate} />
            ))}
          </section>
        ))}

        <div className="mt-auto space-y-1 pt-4">
          {SECONDARY_NAV.map((item) => (
            <NavLink key={item.href} item={item} onNavigate={onNavigate} />
          ))}
        </div>
      </nav>
      <p className="border-t border-sidebar-border px-5 py-4 font-display text-xs text-sidebar-muted">
        Luz que vem da floresta
      </p>
    </div>
  );
}

/** Fixed rail on large screens. The content column offsets itself with lg:pl-64. */
export function Sidebar() {
  return (
    <aside className="fixed inset-y-0 left-0 z-40 hidden w-64 border-r border-sidebar-border bg-sidebar text-sidebar-foreground lg:block">
      <SidebarContent />
    </aside>
  );
}

/**
 * Below lg the rail becomes an overlay drawer. It is built on the Dialog
 * primitive directly because the shared DialogContent is centre-anchored and a
 * drawer has to sit flush against the left edge.
 */
export function MobileSidebar() {
  const [open, setOpen] = React.useState(false);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="ghost" size="icon" className="lg:hidden" aria-label="Abrir menu">
          <Menu className="size-5" />
        </Button>
      </DialogTrigger>
      <DialogPortal>
        <DialogOverlay />
        <DialogPrimitive.Content
          data-slot="dialog-content"
          className="fixed inset-y-0 left-0 z-50 w-72 max-w-[85vw] border-r border-sidebar-border bg-sidebar text-sidebar-foreground shadow-xl duration-200 outline-none data-[state=open]:animate-in data-[state=open]:slide-in-from-left-full data-[state=closed]:animate-out data-[state=closed]:slide-out-to-left-full"
        >
          <DialogTitle className="sr-only">Navegação</DialogTitle>
          <DialogDescription className="sr-only">
            Menu principal do painel Folha Rainha
          </DialogDescription>
          <DialogPrimitive.Close
            className="absolute top-4 right-3 rounded-md p-1 text-sidebar-muted transition-colors hover:text-sidebar-foreground focus-visible:ring-[3px] focus-visible:ring-accent/40 focus-visible:outline-none"
            aria-label="Fechar menu"
          >
            <X className="size-4" />
          </DialogPrimitive.Close>
          <SidebarContent onNavigate={() => setOpen(false)} />
        </DialogPrimitive.Content>
      </DialogPortal>
    </Dialog>
  );
}
