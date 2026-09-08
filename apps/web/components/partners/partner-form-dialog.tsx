'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { Loader2, TriangleAlert } from 'lucide-react';
import { toast } from 'sonner';

import { createPartner, deletePartner, updatePartner } from '@/app/(dashboard)/partners/actions';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { PartnerDetail, PartnerInput } from '@/types/api';

interface PartnerFormDialogProps {
  /** Absent for "Novo parceiro"; present turns the dialog into an edit. */
  partner?: PartnerDetail;
  trigger: React.ReactNode;
}

interface FormState {
  name: string;
  handle: string;
  email: string;
  phone: string;
  document: string;
  defaultCommissionPercent: string;
  notes: string;
  isActive: boolean;
}

const EMPTY: FormState = {
  name: '',
  handle: '',
  email: '',
  phone: '',
  document: '',
  defaultCommissionPercent: '',
  notes: '',
  isActive: true,
};

function toFormState(partner?: PartnerDetail): FormState {
  if (!partner) return EMPTY;
  return {
    name: partner.name,
    handle: partner.handle ?? '',
    email: partner.email ?? '',
    phone: partner.phone ?? '',
    document: partner.document ?? '',
    defaultCommissionPercent:
      partner.defaultCommissionPercent === null
        ? ''
        : String(partner.defaultCommissionPercent).replace('.', ','),
    notes: partner.notes ?? '',
    isActive: partner.isActive,
  };
}

/** Blank clears the field; the API stores null rather than an empty string. */
function nullable(value: string): string | null {
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

/** "10,5" and "10.5" are the same rate to someone typing in Portuguese. */
function parsePercent(raw: string): number | null | 'invalid' {
  const trimmed = raw.trim();
  if (trimmed === '') return null;
  const parsed = Number(trimmed.replace(',', '.'));
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > 100) return 'invalid';
  return Math.round(parsed * 100) / 100;
}

/**
 * Cadastro do parceiro. The record is entirely ours — no storefront has a
 * notion of "quem vende para a loja" — so nothing here is pushed anywhere.
 *
 * The same dialog creates and edits: it is the same set of fields, and keeping
 * one component is what stops the two forms from drifting apart.
 */
export function PartnerFormDialog({ partner, trigger }: PartnerFormDialogProps) {
  const router = useRouter();
  const editing = partner !== undefined;

  const [open, setOpen] = React.useState(false);
  const [form, setForm] = React.useState<FormState>(() => toFormState(partner));
  const [error, setError] = React.useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = React.useState(false);
  const [pending, startTransition] = React.useTransition();

  function onOpenChange(next: boolean) {
    if (pending) return;
    // Reopening always starts from what the server currently holds, so a
    // discarded draft never comes back on the second click.
    if (next) {
      setForm(toFormState(partner));
      setError(null);
      setConfirmingDelete(false);
    }
    setOpen(next);
  }

  function set<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((state) => ({ ...state, [key]: value }));
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const name = form.name.trim();
    if (!name) {
      setError('Informe o nome do parceiro.');
      return;
    }

    const percent = parsePercent(form.defaultCommissionPercent);
    if (percent === 'invalid') {
      setError('A comissão padrão precisa ser um número entre 0 e 100.');
      return;
    }

    const input: PartnerInput = {
      name,
      handle: nullable(form.handle.replace(/^@/, '')),
      email: nullable(form.email),
      phone: nullable(form.phone),
      document: nullable(form.document),
      notes: nullable(form.notes),
      defaultCommissionPercent: percent,
      isActive: form.isActive,
    };

    setError(null);
    startTransition(async () => {
      const result = editing
        ? await updatePartner(partner.id, input)
        : await createPartner(input);

      if (!result.ok) {
        setError(result.message);
        toast.error(result.message);
        return;
      }

      toast.success(editing ? 'Parceiro atualizado.' : `Parceiro "${name}" cadastrado.`);
      setOpen(false);
    });
  }

  function handleDelete() {
    if (!editing) return;

    setError(null);
    startTransition(async () => {
      const result = await deletePartner(partner.id);
      if (!result.ok) {
        setError(result.message);
        toast.error(result.message);
        setConfirmingDelete(false);
        return;
      }

      toast.success('Parceiro excluído.');
      setOpen(false);
      router.push('/partners');
    });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{editing ? 'Editar parceiro' : 'Novo parceiro'}</DialogTitle>
          <DialogDescription>
            Quem divulga a loja e recebe comissão. Os cupons são vinculados na aba{' '}
            <strong className="font-medium text-foreground">Cupons</strong>.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="partner-name">Nome</Label>
            <Input
              id="partner-name"
              value={form.name}
              onChange={(event) => set('name', event.target.value)}
              maxLength={160}
              required
              autoComplete="off"
              disabled={pending}
              placeholder="Ex.: Ema Nascimento"
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2 sm:*:min-w-0">
            <div className="space-y-2">
              <Label htmlFor="partner-handle">Perfil / @</Label>
              <Input
                id="partner-handle"
                value={form.handle}
                onChange={(event) => set('handle', event.target.value)}
                maxLength={80}
                autoComplete="off"
                disabled={pending}
                placeholder="emanandoaxe"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="partner-percent">Comissão padrão (%)</Label>
              <Input
                id="partner-percent"
                value={form.defaultCommissionPercent}
                onChange={(event) => set('defaultCommissionPercent', event.target.value)}
                inputMode="decimal"
                maxLength={6}
                disabled={pending}
                placeholder="10"
                className="tabular"
              />
              <p className="text-xs text-muted-foreground">
                Aplicada ao vincular um cupom que ainda não tem percentual.
              </p>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 sm:*:min-w-0">
            <div className="space-y-2">
              <Label htmlFor="partner-email">E-mail</Label>
              <Input
                id="partner-email"
                type="email"
                value={form.email}
                onChange={(event) => set('email', event.target.value)}
                maxLength={180}
                autoComplete="off"
                disabled={pending}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="partner-phone">Telefone</Label>
              <Input
                id="partner-phone"
                value={form.phone}
                onChange={(event) => set('phone', event.target.value)}
                maxLength={40}
                autoComplete="off"
                disabled={pending}
              />
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="partner-document">CPF / CNPJ</Label>
            <Input
              id="partner-document"
              value={form.document}
              onChange={(event) => set('document', event.target.value)}
              maxLength={40}
              autoComplete="off"
              disabled={pending}
              className="tabular"
            />
            <p className="text-xs text-muted-foreground">
              Usado no repasse — é o dado que o contador pede junto da nota.
            </p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="partner-notes">Observações</Label>
            <textarea
              id="partner-notes"
              value={form.notes}
              onChange={(event) => set('notes', event.target.value)}
              rows={3}
              maxLength={5000}
              disabled={pending}
              placeholder="Chave Pix, combinado de divulgação, prazo de pagamento…"
              className="flex w-full min-w-0 rounded-md border border-input bg-card px-3 py-2 text-sm shadow-xs outline-none transition-[color,box-shadow] placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50"
            />
          </div>

          <label className="flex items-start gap-3 rounded-lg border bg-muted/30 px-3 py-2.5">
            <input
              type="checkbox"
              checked={form.isActive}
              onChange={(event) => set('isActive', event.target.checked)}
              disabled={pending}
              className="mt-0.5 size-4 shrink-0 accent-primary"
            />
            <span className="min-w-0 text-sm">
              <span className="block font-medium text-foreground">Parceiro ativo</span>
              <span className="block text-xs text-muted-foreground">
                Um parceiro inativo some do topo da lista, mas o histórico e os cupons dele
                continuam intactos.
              </span>
            </span>
          </label>

          {error ? (
            <p className="flex items-start gap-2 text-sm text-destructive" role="alert">
              <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
              {error}
            </p>
          ) : null}

          <DialogFooter className="sm:justify-between">
            {editing ? (
              <Button
                type="button"
                variant={confirmingDelete ? 'destructive' : 'ghost'}
                disabled={pending}
                onClick={() => (confirmingDelete ? handleDelete() : setConfirmingDelete(true))}
                className={confirmingDelete ? undefined : 'text-destructive hover:text-destructive'}
              >
                {confirmingDelete ? 'Confirmar exclusão' : 'Excluir'}
              </Button>
            ) : (
              <span />
            )}

            <div className="flex flex-col-reverse gap-2 sm:flex-row">
              <DialogClose asChild>
                <Button type="button" variant="outline" disabled={pending}>
                  Cancelar
                </Button>
              </DialogClose>
              <Button type="submit" disabled={pending}>
                {pending ? <Loader2 className="animate-spin" aria-hidden /> : null}
                {editing ? 'Salvar alterações' : 'Cadastrar parceiro'}
              </Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
