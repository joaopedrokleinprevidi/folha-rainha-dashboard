import type { Metadata } from 'next';
import { Plug } from 'lucide-react';

import { AccountCard } from '@/components/settings/account-card';
import { AppearanceCard } from '@/components/settings/appearance-card';
import { SettingsLinkCard } from '@/components/settings/settings-link-card';
import { StoreSettingsForm } from '@/components/settings/store-settings-form';
import { PageHeader } from '@/components/shared/page-header';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { apiFetch, apiFetchOrNull } from '@/lib/api';
import type { AuthUser, ConnectionStatus, StoreSummary } from '@/types/api';

export const metadata: Metadata = {
  title: 'Configurações',
  description: 'Conta, dados da loja, aparência e integrações do painel Folha Rainha.',
};

const CONNECTION_LABELS: Record<ConnectionStatus, string> = {
  CONNECTED: 'Nuvemshop conectada',
  DISCONNECTED: 'Nuvemshop desconectada',
  ERROR: 'Integração com erro',
};

const CURRENCY_NAMES: Record<string, string> = {
  BRL: 'Real brasileiro',
  USD: 'Dólar americano',
  EUR: 'Euro',
};

export default async function SettingsPage() {
  const [user, store] = await Promise.all([
    apiFetch<AuthUser>('/auth/me'),
    apiFetchOrNull<StoreSummary>('/stores/current'),
  ]);

  return (
    <>
      <PageHeader
        title="Configurações"
        description="Conta, dados da loja e preferências do painel."
      />

      <div className="grid max-w-4xl gap-6 *:min-w-0">
        <AccountCard user={user} />
        <StoreCard store={store} />
        <AppearanceCard />

        <SettingsLinkCard
          href="/settings/integrations"
          icon={Plug}
          title="Integrações"
          description="Conectar a Nuvemshop, sincronizar agora e acompanhar o histórico."
          meta={
            store?.connectionStatus
              ? CONNECTION_LABELS[store.connectionStatus]
              : 'Nenhuma loja conectada'
          }
        />
      </div>
    </>
  );
}

function StoreCard({ store }: { store: StoreSummary | null }) {
  if (!store) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Loja</CardTitle>
          <CardDescription>
            Nenhuma loja cadastrada ainda. Conecte a Nuvemshop em Integrações para que os dados da
            loja apareçam aqui.
          </CardDescription>
        </CardHeader>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-1.5">
            <CardTitle>Loja</CardTitle>
            <CardDescription>
              Nome, domínio e moeda vêm da plataforma e são atualizados a cada sincronização. As
              preferências abaixo são só suas: mudam como o painel lê os mesmos dados, nunca os
              dados.
            </CardDescription>
          </div>
          {store.isDemo ? <Badge variant="warning">Dados de demonstração</Badge> : null}
        </div>
      </CardHeader>

      <CardContent className="space-y-6">
        <dl className="grid gap-4 sm:grid-cols-3">
          <Field label="Nome" value={store.name} />
          <Field label="Domínio" value={store.domain ?? '—'} />
          <Field
            label="Moeda"
            value={
              CURRENCY_NAMES[store.currency]
                ? `${store.currency} · ${CURRENCY_NAMES[store.currency]}`
                : store.currency
            }
          />
        </dl>

        <div className="border-t pt-5">
          <StoreSettingsForm store={store} />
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
