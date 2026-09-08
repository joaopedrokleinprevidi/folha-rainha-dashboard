import type { Metadata } from 'next';

import { LoginForm } from './login-form';
import { BrandMark } from '@/components/layout/brand-mark';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

export const metadata: Metadata = {
  title: 'Entrar',
  description: 'Acesse o painel de gestão da Loja Folha Rainha.',
};

interface LoginPageProps {
  searchParams: Promise<{ next?: string | string[] }>;
}

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const params = await searchParams;
  const nextParam = Array.isArray(params.next) ? params.next[0] : params.next;
  const redirectTo =
    nextParam && nextParam.startsWith('/') && !nextParam.startsWith('//') ? nextParam : undefined;

  return (
    <div className="flex min-h-svh bg-background">
      <BrandPanel />

      <main className="flex flex-1 flex-col justify-center px-5 py-12 sm:px-8 lg:px-12">
        <div className="mx-auto w-full max-w-sm">
          <div className="mb-8 flex items-center gap-3 lg:hidden">
            <BrandMark className="size-10" priority />
            <span className="min-w-0">
              <span className="block font-display text-lg leading-tight text-foreground">
                Folha Rainha
              </span>
              <span className="block text-[10px] tracking-[0.16em] text-muted-foreground uppercase">
                Gestão &amp; Analytics
              </span>
            </span>
          </div>

          <Card className="gap-5 border-border/70">
            <CardHeader>
              <CardTitle className="text-xl">Entrar</CardTitle>
              <CardDescription>
                Use as credenciais da loja para acessar o painel de gestão.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <LoginForm redirectTo={redirectTo} />
            </CardContent>
          </Card>

          <DemoCredentials />

          <p className="mt-8 text-center text-xs text-muted-foreground">
            Loja Folha Rainha · lojafolharainha.com.br
          </p>
        </div>
      </main>
    </div>
  );
}

/** The one place in the app where the brand gets to speak before the data does. */
function BrandPanel() {
  return (
    <aside className="relative hidden w-[44%] max-w-[36rem] flex-col justify-between overflow-hidden bg-sidebar p-12 text-sidebar-foreground lg:flex">
      <div
        aria-hidden
        className="pointer-events-none absolute -top-24 -right-24 size-96 rounded-full bg-accent/10 blur-3xl"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute -bottom-32 -left-20 size-80 rounded-full bg-primary/20 blur-3xl"
      />

      <div className="relative flex items-center gap-3">
        <BrandMark className="size-14 rounded-2xl p-1.5" priority />
        <span>
          <span className="block font-display text-lg leading-tight">Folha Rainha</span>
          <span className="block text-[10px] tracking-[0.16em] text-sidebar-muted uppercase">
            Gestão &amp; Analytics
          </span>
        </span>
      </div>

      <div className="relative max-w-sm">
        <p className="font-display text-[2rem] leading-[1.15] text-sidebar-foreground">
          Luz que vem da floresta
        </p>
        <p className="mt-5 text-sm leading-relaxed text-sidebar-muted">
          Produtos, pedidos, clientes e estoque da loja reunidos em um só lugar — para você cuidar
          do que a floresta manda e deixar os números por nossa conta.
        </p>
      </div>

      <p className="relative text-xs text-sidebar-muted">
        Camisetas, canecas e guias · Umbanda e Santo Daime
      </p>
    </aside>
  );
}

function DemoCredentials() {
  if (process.env.NODE_ENV === 'production') return null;

  return (
    <div className="mt-6 rounded-lg border border-dashed px-4 py-3 text-xs leading-relaxed text-muted-foreground">
      <p className="font-medium text-foreground">Ambiente de desenvolvimento</p>
      <p className="mt-1">
        E-mail <span className="tabular">admin@lojafolharainha.com.br</span>
        <br />
        Senha <span className="tabular">folharainha2026</span>
      </p>
    </div>
  );
}
