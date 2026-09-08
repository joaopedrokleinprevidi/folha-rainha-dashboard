import type { ReactNode } from 'react';
import { ExternalLink, Store, TriangleAlert } from 'lucide-react';

import {
  ConnectButton,
  DisconnectDialog,
  SyncButton,
} from '@/components/settings/integration-actions';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { formatDate, formatRelative } from '@/lib/format';
import type { IntegrationStatus } from '@/types/api';

/** Shown so the operator can paste it straight into the Partner Portal. */
const CALLBACK_URL = `${(process.env.API_URL ?? 'http://localhost:3333').replace(
  /\/$/,
  '',
)}/api/integrations/nuvemshop/callback`;

export function NuvemshopCard({ status }: { status: IntegrationStatus }) {
  if (!status.configured) return <NotConfigured />;
  if (!status.connected) return <NotConnected lastError={status.lastError} />;
  return <Connected status={status} />;
}

/** (a) The server is missing NUVEMSHOP_CLIENT_ID / NUVEMSHOP_CLIENT_SECRET. */
function NotConfigured() {
  return (
    <Card className="border-warning/40 bg-warning/8">
      <CardHeader>
        <div className="flex items-start gap-3">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-warning/20 text-warning">
            <TriangleAlert className="size-5" aria-hidden />
          </span>
          <div className="min-w-0 space-y-1.5">
            <CardTitle>Nuvemshop ainda não configurada no servidor</CardTitle>
            <CardDescription>
              As credenciais do aplicativo não foram definidas, então a conexão não pode ser
              iniciada. Defina <code className="tabular">NUVEMSHOP_CLIENT_ID</code> e{' '}
              <code className="tabular">NUVEMSHOP_CLIENT_SECRET</code> nas variáveis de ambiente da
              API e publique de novo.
            </CardDescription>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-5">
        <ol className="space-y-3 text-sm text-foreground">
          <Step index={1}>
            Entre no{' '}
            <a
              href="https://partners.nuvemshop.com.br/"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 font-medium underline-offset-4 hover:underline"
            >
              Portal de Parceiros da Nuvemshop
              <ExternalLink className="size-3" aria-hidden />
            </a>{' '}
            e abra (ou crie) o aplicativo da loja.
          </Step>
          <Step index={2}>
            Em <span className="font-medium">URL de redirecionamento</span>, informe:
            <code className="mt-1.5 block overflow-x-auto rounded-md border bg-card px-3 py-2 text-xs text-muted-foreground">
              {CALLBACK_URL}
            </code>
          </Step>
          <Step index={3}>
            Marque os escopos de leitura de produtos, pedidos, clientes e da própria loja.
          </Step>
          <Step index={4}>
            Copie o <span className="font-medium">Client ID</span> e o{' '}
            <span className="font-medium">Client Secret</span> para as variáveis de ambiente da API
            e reinicie o serviço.
          </Step>
        </ol>

        <div className="flex flex-wrap items-center gap-3 border-t border-warning/25 pt-4">
          <ConnectButton disabled />
          <p className="text-xs text-muted-foreground">
            O botão libera assim que a API reconhecer as credenciais.
          </p>
        </div>
      </CardContent>
    </Card>
  );
}

/** (b) Credentials are in place, but nobody has authorised the app yet. */
function NotConnected({ lastError }: { lastError: string | null }) {
  return (
    <Card>
      <CardHeader>
        <div className="flex items-start gap-3">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <Store className="size-5" aria-hidden />
          </span>
          <div className="min-w-0 space-y-1.5">
            <CardTitle>Nuvemshop</CardTitle>
            <CardDescription>
              Conecte a loja para importar produtos, pedidos, clientes e estoque automaticamente.
              Você será levada à Nuvemshop para autorizar o acesso e volta para cá em seguida.
            </CardDescription>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {lastError ? (
          <p className="rounded-lg border border-destructive/25 bg-destructive/10 px-3 py-2.5 text-sm text-destructive">
            A última tentativa terminou com erro: {lastError}
          </p>
        ) : null}
        <ConnectButton />
      </CardContent>
    </Card>
  );
}

/** (c) Live connection. */
function Connected({ status }: { status: IntegrationStatus }) {
  const scopes = (status.scope ?? '')
    .split(/[\s,]+/)
    .map((scope) => scope.trim())
    .filter(Boolean);

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 space-y-1.5">
            <div className="flex items-center gap-2">
              <span className="relative flex size-2.5 shrink-0" aria-hidden>
                <span className="absolute inline-flex size-full animate-ping rounded-full bg-success/60" />
                <span className="relative inline-flex size-2.5 rounded-full bg-success" />
              </span>
              <CardTitle>Nuvemshop conectada</CardTitle>
            </div>
            <CardDescription>
              {status.storeName ?? 'Loja'}
              {status.storeDomain ? (
                <>
                  {' · '}
                  <a
                    href={toHref(status.storeDomain)}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 underline-offset-4 hover:underline"
                  >
                    {status.storeDomain}
                    <ExternalLink className="size-3" aria-hidden />
                  </a>
                </>
              ) : null}
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <SyncButton storeId={status.storeId} />
            <DisconnectDialog storeId={status.storeId} storeName={status.storeName} />
          </div>
        </div>
      </CardHeader>

      <CardContent className="space-y-5">
        {status.lastError ? (
          <p className="rounded-lg border border-destructive/25 bg-destructive/10 px-3 py-2.5 text-sm text-destructive">
            Último erro reportado pela integração: {status.lastError}
          </p>
        ) : null}

        <dl className="grid gap-4 border-t pt-5 sm:grid-cols-2">
          <div className="space-y-1">
            <dt className="text-xs tracking-[0.08em] text-muted-foreground uppercase">
              Conectado em
            </dt>
            <dd className="tabular text-sm text-foreground">{formatDate(status.connectedAt)}</dd>
          </div>
          <div className="space-y-1">
            <dt className="text-xs tracking-[0.08em] text-muted-foreground uppercase">
              Última sincronização
            </dt>
            <dd className="text-sm text-foreground">{formatRelative(status.lastSyncedAt)}</dd>
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <dt className="text-xs tracking-[0.08em] text-muted-foreground uppercase">
              Permissões concedidas
            </dt>
            <dd className="flex flex-wrap gap-1.5">
              {scopes.length > 0 ? (
                scopes.map((scope) => (
                  <Badge key={scope} variant="outline" className="tabular font-normal">
                    {scope}
                  </Badge>
                ))
              ) : (
                <span className="text-sm text-muted-foreground">
                  A plataforma não informou os escopos.
                </span>
              )}
            </dd>
          </div>
        </dl>
      </CardContent>
    </Card>
  );
}

function Step({ index, children }: { index: number; children: ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className="tabular mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-warning/25 text-xs font-medium text-warning-foreground">
        {index}
      </span>
      <span className="min-w-0 leading-relaxed">{children}</span>
    </li>
  );
}

function toHref(domain: string): string {
  return /^https?:\/\//.test(domain) ? domain : `https://${domain}`;
}
