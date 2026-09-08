import { CircleCheck, TriangleAlert } from 'lucide-react';

/**
 * Codes come from the API's OAuth callback, which always answers with a
 * redirect — never a JSON error page — so this is the only place the operator
 * ever learns why a connection attempt failed.
 */
const ERROR_MESSAGES: Record<string, string> = {
  missing_params:
    'A Nuvemshop não enviou os dados necessários para concluir a conexão. Tente conectar novamente.',
  invalid_state:
    'Não reconhecemos esta tentativa de conexão. Comece de novo a partir deste painel.',
  state_already_used:
    'Este link de autorização já foi usado. Clique em "Conectar Nuvemshop" para gerar um novo.',
  expired_state:
    'O tempo para concluir a autorização acabou. A conexão precisa ser feita em até 10 minutos.',
  exchange_failed:
    'A Nuvemshop recusou a troca de credenciais. Confira o Client ID e o Client Secret do aplicativo no Portal de Parceiros.',
  connect_failed:
    'Não foi possível concluir a conexão com a Nuvemshop. Tente de novo em alguns instantes.',
};

interface IntegrationBannerProps {
  connected: boolean;
  errorCode?: string;
}

export function IntegrationBanner({ connected, errorCode }: IntegrationBannerProps) {
  if (errorCode) {
    return (
      <div
        role="alert"
        className="flex items-start gap-3 rounded-xl border border-destructive/25 bg-destructive/10 px-4 py-3.5"
      >
        <TriangleAlert className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden />
        <div className="min-w-0 space-y-0.5">
          <p className="text-sm font-medium text-destructive">A conexão não foi concluída</p>
          <p className="text-sm text-foreground">
            {ERROR_MESSAGES[errorCode] ??
              'Não foi possível concluir a conexão com a Nuvemshop. Tente novamente.'}
          </p>
        </div>
      </div>
    );
  }

  if (connected) {
    return (
      <div
        role="status"
        className="flex items-start gap-3 rounded-xl border border-success/25 bg-success/10 px-4 py-3.5"
      >
        <CircleCheck className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />
        <div className="min-w-0 space-y-0.5">
          <p className="text-sm font-medium text-success">Nuvemshop conectada com sucesso</p>
          <p className="text-sm text-foreground">
            A primeira sincronização já começou. Os produtos, pedidos e clientes aparecem no painel
            conforme forem chegando.
          </p>
        </div>
      </div>
    );
  }

  return null;
}
