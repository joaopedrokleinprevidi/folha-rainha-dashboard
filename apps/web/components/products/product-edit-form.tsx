'use client';

import * as React from 'react';
import { Loader2, TriangleAlert } from 'lucide-react';
import { toast } from 'sonner';

import { updateProduct } from '@/app/(dashboard)/products/actions';
import { PRODUCT_STATUS_LABELS } from '@/components/shared/status-badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import type { ProductStatus, UpdateProductInput } from '@/types/api';

const STATUS_VALUES: ProductStatus[] = ['ACTIVE', 'DRAFT', 'ARCHIVED'];

interface ProductEditFormProps {
  productId: string;
  name: string;
  description: string | null;
  status: ProductStatus;
}

interface FormState {
  name: string;
  description: string;
  status: ProductStatus;
}

function toFormState({ name, description, status }: Omit<ProductEditFormProps, 'productId'>): FormState {
  return { name, description: description ?? '', status };
}

export function ProductEditForm({ productId, name, description, status }: ProductEditFormProps) {
  const incoming = toFormState({ name, description, status });

  const [saved, setSaved] = React.useState(incoming);
  const [form, setForm] = React.useState(incoming);
  const [error, setError] = React.useState<string | null>(null);
  const [pending, startTransition] = React.useTransition();

  // The server re-renders this card after every save and after a navigation.
  // When the props no longer match the last value we started from, the fields
  // adopt the fresh data instead of showing a stale draft.
  if (
    saved.name !== incoming.name ||
    saved.description !== incoming.description ||
    saved.status !== incoming.status
  ) {
    setSaved(incoming);
    setForm(incoming);
    setError(null);
  }

  const trimmedName = form.name.trim();
  const dirty =
    trimmedName !== saved.name ||
    form.description !== saved.description ||
    form.status !== saved.status;

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!trimmedName) {
      setError('O nome não pode ficar vazio.');
      return;
    }

    // Only what changed. Sending `status` on a save that only fixed a typo in
    // the name would push our last-synced visibility back to the store, and
    // re-publish a product the owner had just hidden in the platform's admin.
    const input: UpdateProductInput = {};
    if (trimmedName !== saved.name) input.name = trimmedName;
    if (form.description !== saved.description) {
      input.description = form.description.trim() === '' ? null : form.description;
    }
    if (form.status !== saved.status) input.status = form.status;

    if (Object.keys(input).length === 0) return;

    setError(null);
    startTransition(async () => {
      const result = await updateProduct(productId, input);

      if (result.ok) {
        if (result.warning) toast.warning(result.warning);
        else toast.success('Produto atualizado.');
      } else {
        setError(result.message);
        toast.error(result.message);
      }
    });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Informações do produto</CardTitle>
        <CardDescription>
          Com a loja conectada, a alteração é enviada para ela antes de ser salva aqui — se a loja
          recusar, nada muda. Sem conexão, fica só no painel.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="space-y-5">
          <div className="space-y-2">
            <Label htmlFor="product-name">Nome</Label>
            <Input
              id="product-name"
              value={form.name}
              onChange={(event) => setForm((state) => ({ ...state, name: event.target.value }))}
              maxLength={200}
              required
              disabled={pending}
              aria-invalid={error !== null && trimmedName === ''}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="product-description">Descrição</Label>
            <textarea
              id="product-description"
              value={form.description}
              onChange={(event) =>
                setForm((state) => ({ ...state, description: event.target.value }))
              }
              rows={6}
              maxLength={20000}
              disabled={pending}
              placeholder="Conte a história da peça, o tecido, a modelagem…"
              className="flex w-full min-w-0 rounded-md border border-input bg-card px-3 py-2 text-sm shadow-xs outline-none transition-[color,box-shadow] placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50"
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="product-status">Status</Label>
            <Select
              value={form.status}
              onValueChange={(value) =>
                setForm((state) => ({ ...state, status: value as ProductStatus }))
              }
              disabled={pending}
            >
              <SelectTrigger id="product-status" className="w-full sm:w-56">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {STATUS_VALUES.map((value) => (
                  <SelectItem key={value} value={value}>
                    {PRODUCT_STATUS_LABELS[value]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {error ? (
            <p className="flex items-start gap-2 text-sm text-destructive" role="alert">
              <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
              {error}
            </p>
          ) : null}

          <div className="flex items-center gap-2">
            <Button type="submit" disabled={pending || !dirty}>
              {pending ? <Loader2 className="animate-spin" aria-hidden /> : null}
              Salvar alterações
            </Button>
            {dirty && !pending ? (
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  setForm(saved);
                  setError(null);
                }}
              >
                Descartar
              </Button>
            ) : null}
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
