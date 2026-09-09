'use client';

import * as React from 'react';
import { ChevronDown, LogOut } from 'lucide-react';

import { logout } from '@/app/(dashboard)/actions';
import { MobileSidebar } from '@/components/layout/sidebar';
import { ThemeToggle } from '@/components/layout/theme-toggle';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { initials } from '@/lib/format';
import type { AuthUser } from '@/types/api';

const ROLE_LABELS: Record<AuthUser['role'], string> = {
  OWNER: 'Proprietária',
  ADMIN: 'Administração',
  STAFF: 'Equipe',
};

interface TopbarProps {
  user: AuthUser;
  storeName?: string | null;
  /** The real-store / training tabs. Rendered by the layout, which owns the mode. */
  modeSwitch?: React.ReactNode;
  /** Breadcrumb slot — pages can render their own trail here. */
  children?: React.ReactNode;
}

export function Topbar({ user, storeName, children, modeSwitch }: TopbarProps) {
  return (
    <header className="sticky top-0 z-30 border-b bg-background/80 backdrop-blur-md supports-[backdrop-filter]:bg-background/70">
      <div className="flex h-16 items-center gap-2 px-4 lg:px-8">
        <MobileSidebar />
        <div className="min-w-0 flex-1">
          {children ?? (
            <div className="flex min-w-0 items-center gap-2">
              <span className="size-1.5 shrink-0 rounded-full bg-primary" aria-hidden />
              <span className="truncate text-sm text-muted-foreground">
                {storeName ?? 'Folha Rainha'}
              </span>
            </div>
          )}
        </div>
        {modeSwitch}
        <ThemeToggle />
        <UserMenu user={user} />
      </div>
    </header>
  );
}

function UserMenu({ user }: { user: AuthUser }) {
  const [pending, startTransition] = React.useTransition();

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" className="h-10 gap-2 px-2" aria-label="Abrir menu da conta">
          <Avatar>
            <AvatarFallback>{initials(user.name)}</AvatarFallback>
          </Avatar>
          <span className="hidden max-w-[10rem] truncate text-sm font-medium sm:block">
            {user.name}
          </span>
          <ChevronDown className="hidden size-4 text-muted-foreground sm:block" aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuLabel className="flex flex-col gap-0.5 py-2">
          <span className="truncate text-sm font-medium">{user.name}</span>
          <span className="truncate text-xs font-normal text-muted-foreground">{user.email}</span>
          <span className="mt-1 text-[10px] tracking-[0.12em] text-muted-foreground uppercase">
            {ROLE_LABELS[user.role]}
          </span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          variant="destructive"
          disabled={pending}
          onSelect={(event) => {
            event.preventDefault();
            startTransition(async () => {
              await logout();
            });
          }}
        >
          <LogOut />
          {pending ? 'Saindo...' : 'Sair'}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
