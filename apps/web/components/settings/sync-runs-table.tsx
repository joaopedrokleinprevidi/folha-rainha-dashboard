import { History } from 'lucide-react';

import { EmptyState } from '@/components/shared/empty-state';
import { TableShell } from '@/components/shared/data-table-shell';
import { Badge, type badgeVariants } from '@/components/ui/badge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { formatDateTime, formatNumber } from '@/lib/format';
import type { SyncRunSummary, SyncStatus, SyncTrigger } from '@/types/api';
import type { VariantProps } from 'class-variance-authority';

type BadgeVariant = NonNullable<VariantProps<typeof badgeVariants>['variant']>;

const TRIGGER_LABELS: Record<SyncTrigger, string> = {
  INITIAL: 'Primeira carga',
  MANUAL: 'Manual',
  WEBHOOK: 'Webhook',
  SCHEDULED: 'Agendada',
};

const STATUS_LABELS: Record<SyncStatus, string> = {
  RUNNING: 'Em andamento',
  SUCCESS: 'Concluída',
  PARTIAL: 'Parcial',
  FAILED: 'Falhou',
};

const STATUS_VARIANTS: Record<SyncStatus, BadgeVariant> = {
  RUNNING: 'secondary',
  SUCCESS: 'success',
  PARTIAL: 'warning',
  FAILED: 'destructive',
};

/** Singular / plural for each resource the sync writes counters for. */
const RESOURCE_LABELS: Record<string, [string, string]> = {
  store: ['loja', 'lojas'],
  products: ['produto', 'produtos'],
  customers: ['cliente', 'clientes'],
  orders: ['pedido', 'pedidos'],
};

export function SyncRunsTable({ runs }: { runs: SyncRunSummary[] }) {
  if (runs.length === 0) {
    return (
      <EmptyState
        icon={<History />}
        title="Nenhuma sincronização ainda"
        description="Assim que a loja for conectada e a primeira carga rodar, o histórico aparece aqui."
      />
    );
  }

  return (
    <TableShell>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Início</TableHead>
            <TableHead>Gatilho</TableHead>
            <TableHead>Situação</TableHead>
            <TableHead className="text-right">Duração</TableHead>
            <TableHead className="w-full">Resumo</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {runs.map((run) => (
            <TableRow key={run.id} className="align-top">
              <TableCell className="tabular text-muted-foreground">
                {formatDateTime(run.startedAt)}
              </TableCell>
              <TableCell>{TRIGGER_LABELS[run.trigger] ?? run.trigger}</TableCell>
              <TableCell>
                <Badge variant={STATUS_VARIANTS[run.status]}>
                  {STATUS_LABELS[run.status] ?? run.status}
                </Badge>
              </TableCell>
              <TableCell className="tabular text-right text-muted-foreground">
                {formatDuration(run.startedAt, run.finishedAt)}
              </TableCell>
              <TableCell className="max-w-md whitespace-normal">
                <p className="text-foreground">{summarizeStats(run)}</p>
                {run.error ? (
                  <p className="mt-1 text-xs break-words text-destructive">{run.error}</p>
                ) : null}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableShell>
  );
}

/** "32 produtos · 140 clientes · 520 pedidos" */
function summarizeStats(run: SyncRunSummary): string {
  if (!run.stats) {
    return run.status === 'RUNNING' ? 'Coletando dados...' : 'Sem registros processados.';
  }

  const parts: string[] = [];
  let failed = 0;

  for (const [resource, counters] of Object.entries(run.stats)) {
    failed += counters.failed;
    const total = counters.created + counters.updated;
    if (total === 0) continue;

    const labels = RESOURCE_LABELS[resource] ?? [resource, resource];
    parts.push(`${formatNumber(total)} ${total === 1 ? labels[0] : labels[1]}`);
  }

  if (parts.length === 0 && failed === 0) {
    return run.status === 'RUNNING' ? 'Coletando dados...' : 'Nada novo para atualizar.';
  }

  if (failed > 0) {
    parts.push(`${formatNumber(failed)} ${failed === 1 ? 'falha' : 'falhas'}`);
  }

  return parts.join(' · ');
}

function formatDuration(startedAt: string, finishedAt: string | null): string {
  if (!finishedAt) return 'em curso';

  const ms = new Date(finishedAt).getTime() - new Date(startedAt).getTime();
  if (!Number.isFinite(ms) || ms < 0) return '—';
  if (ms < 1000) return `${ms} ms`;

  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `${seconds}s`;

  const minutes = Math.floor(seconds / 60);
  return `${minutes}min ${seconds % 60}s`;
}
