import type { ReactNode } from 'react';
import { Mail, MapPin, Phone } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { formatDate, initials } from '@/lib/format';
import type { CustomerDetail } from '@/types/api';

/**
 * The identity block at the top of a customer page. "Cliente desde" prefers the
 * first order over the record's creation date: for an imported store the
 * created row says when the sync ran, not when the person started buying.
 */
export function CustomerProfileHeader({ customer }: { customer: CustomerDetail }) {
  const since = customer.firstOrderAt ?? customer.createdAt;
  const location =
    customer.city && customer.state
      ? `${customer.city}/${customer.state}`
      : (customer.city ?? customer.state);

  return (
    <div className="mb-6 flex flex-col gap-5 border-b pb-6 sm:flex-row sm:items-center lg:mb-8">
      <Avatar className="size-14 shrink-0">
        <AvatarFallback className="font-display text-base">
          {initials(customer.name)}
        </AvatarFallback>
      </Avatar>

      <div className="min-w-0 space-y-2">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="font-display text-2xl leading-tight text-foreground sm:text-[28px]">
            {customer.name}
          </h1>
          {customer.acceptsMarketing ? <Badge variant="outline">Aceita novidades</Badge> : null}
        </div>

        <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-sm text-muted-foreground">
          <ContactItem icon={<Mail />} value={customer.email} />
          <ContactItem icon={<Phone />} value={customer.phone} />
          <ContactItem icon={<MapPin />} value={location} />
        </div>

        <p className="text-xs text-muted-foreground">Cliente desde {formatDate(since)}</p>
      </div>
    </div>
  );
}

function ContactItem({ icon, value }: { icon: ReactNode; value: string | null }) {
  if (!value) return null;

  return (
    <span className="flex min-w-0 items-center gap-1.5">
      <span className="text-muted-foreground/70 [&_svg]:size-3.5" aria-hidden>
        {icon}
      </span>
      <span className="truncate">{value}</span>
    </span>
  );
}
