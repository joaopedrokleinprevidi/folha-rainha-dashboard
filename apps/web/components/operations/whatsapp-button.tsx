import { MessageCircle } from 'lucide-react';

import { whatsappHref } from '@/components/operations/operations-options';
import { Button } from '@/components/ui/button';

interface WhatsappButtonProps {
  phone: string | null;
  name: string;
  storeName: string;
}

/**
 * The reason this screen exists: one tap, a message already written, nothing to
 * type on a phone.
 *
 * A number that cannot be a Brazilian phone renders nothing at all — a button
 * that opens WhatsApp on a dead number is worse than no button, because the
 * operator only finds out after leaving the dashboard.
 */
export function WhatsappButton({ phone, name, storeName }: WhatsappButtonProps) {
  const href = whatsappHref(phone, name, storeName);

  if (!href) {
    return <span className="text-xs text-muted-foreground">sem telefone</span>;
  }

  return (
    <Button variant="outline" size="sm" asChild>
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={`Chamar ${name} no WhatsApp`}
      >
        <MessageCircle aria-hidden />
        WhatsApp
      </a>
    </Button>
  );
}
