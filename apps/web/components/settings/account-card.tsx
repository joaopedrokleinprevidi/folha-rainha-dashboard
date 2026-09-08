import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import type { AuthUser } from '@/types/api';

const ROLE_LABELS: Record<AuthUser['role'], string> = {
  OWNER: 'Proprietária',
  ADMIN: 'Administração',
  STAFF: 'Equipe',
};

const ROLE_DESCRIPTIONS: Record<AuthUser['role'], string> = {
  OWNER: 'Acesso total ao painel, às integrações e às configurações da loja.',
  ADMIN: 'Gerencia catálogo, pedidos e clientes, além das integrações.',
  STAFF: 'Acompanha pedidos e estoque no dia a dia da operação.',
};

/** Read-only for now: accounts are provisioned by the seed, not from the UI. */
export function AccountCard({ user }: { user: AuthUser }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Conta</CardTitle>
        <CardDescription>Os dados do acesso usado neste painel.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <dl className="grid gap-4 sm:grid-cols-2">
          <Field label="Nome" value={user.name} />
          <Field label="E-mail" value={user.email} />
        </dl>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t pt-4">
          <Badge variant="secondary">{ROLE_LABELS[user.role]}</Badge>
          <p className="text-xs text-muted-foreground">{ROLE_DESCRIPTIONS[user.role]}</p>
        </div>
      </CardContent>
    </Card>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 space-y-1">
      <dt className="text-xs tracking-[0.08em] text-muted-foreground uppercase">{label}</dt>
      <dd className="truncate text-sm text-foreground">{value}</dd>
    </div>
  );
}
