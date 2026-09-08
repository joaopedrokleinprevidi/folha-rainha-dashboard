'use client';

import { useState, useTransition } from 'react';
import { Link2, Loader2, RefreshCw, Unlink } from 'lucide-react';
import { toast } from 'sonner';

import {
  connectNuvemshop,
  disconnectNuvemshop,
  syncNuvemshop,
} from '@/app/(dashboard)/settings/integrations/actions';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';

/**
 * Sends the browser to the Nuvemshop consent screen. On success the Server
 * Action redirects, so nothing comes back here; only failures resolve.
 */
export function ConnectButton({ disabled }: { disabled?: boolean }) {
  const [pending, startTransition] = useTransition();

  return (
    <Button
      disabled={disabled || pending}
      onClick={() =>
        startTransition(async () => {
          const result = await connectNuvemshop();
          if (result && !result.ok) toast.error(result.message);
        })
      }
    >
      {pending ? (
        <>
          <Loader2 className="size-4 animate-spin" aria-hidden />
          Abrindo a Nuvemshop...
        </>
      ) : (
        <>
          <Link2 className="size-4" aria-hidden />
          Conectar Nuvemshop
        </>
      )}
    </Button>
  );
}

export function SyncButton({ storeId }: { storeId: string | null }) {
  const [pending, startTransition] = useTransition();

  return (
    <Button
      variant="outline"
      disabled={pending}
      onClick={() =>
        startTransition(async () => {
          const result = await syncNuvemshop(storeId);
          if (result.ok) toast.success(result.message);
          else toast.error(result.message);
        })
      }
    >
      <RefreshCw className={pending ? 'size-4 animate-spin' : 'size-4'} aria-hidden />
      {pending ? 'Sincronizando...' : 'Sincronizar agora'}
    </Button>
  );
}

export function DisconnectDialog({
  storeId,
  storeName,
}: {
  storeId: string | null;
  storeName: string | null;
}) {
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();

  return (
    <Dialog open={open} onOpenChange={(next) => (pending ? null : setOpen(next))}>
      <DialogTrigger asChild>
        <Button variant="ghost" className="text-muted-foreground hover:text-destructive">
          <Unlink className="size-4" aria-hidden />
          Desconectar
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Desconectar a Nuvemshop?</DialogTitle>
          <DialogDescription>
            {storeName ? `A loja ${storeName} deixa` : 'A loja deixa'} de sincronizar. Produtos,
            pedidos e clientes já importados continuam disponíveis no painel, mas param de ser
            atualizados até que a integração seja refeita.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" disabled={pending} onClick={() => setOpen(false)}>
            Cancelar
          </Button>
          <Button
            variant="destructive"
            disabled={pending}
            onClick={() =>
              startTransition(async () => {
                const result = await disconnectNuvemshop(storeId);
                if (result.ok) {
                  toast.success(result.message);
                  setOpen(false);
                } else {
                  toast.error(result.message);
                }
              })
            }
          >
            {pending ? (
              <>
                <Loader2 className="size-4 animate-spin" aria-hidden />
                Desconectando...
              </>
            ) : (
              'Desconectar'
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
