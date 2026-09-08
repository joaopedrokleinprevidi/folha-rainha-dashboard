import type { ReactNode } from 'react';
import { AtSign, IdCard, Mail, Pencil, Phone } from 'lucide-react';

import { PartnerFormDialog } from '@/components/partners/partner-form-dialog';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { formatDate, initials } from '@/lib/format';
import type { PartnerDetail } from '@/types/api';

/**
 * The identity block. The edit dialog lives here because every field it writes
 * is displayed right below it — the operator changes what they are looking at.
 */
export function PartnerProfileHeader({ partner }: { partner: PartnerDetail }) {
  return (
    <div className="mb-6 flex flex-col gap-5 border-b pb-6 sm:flex-row sm:items-start sm:justify-between lg:mb-8">
      <div className="flex min-w-0 flex-col gap-5 sm:flex-row sm:items-center">
        <Avatar className="size-14 shrink-0">
          <AvatarFallback className="font-display text-base">
            {initials(partner.name)}
          </AvatarFallback>
        </Avatar>

        <div className="min-w-0 space-y-2">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="font-display text-2xl leading-tight text-foreground sm:text-[28px]">
              {partner.name}
            </h1>
            <Badge variant={partner.isActive ? 'success' : 'outline'}>
              {partner.isActive ? 'Ativo' : 'Inativo'}
            </Badge>
            {partner.defaultCommissionPercent !== null ? (
              <Badge variant="outline" className="tabular">
                Padrão {partner.defaultCommissionPercent}%
              </Badge>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-sm text-muted-foreground">
            <ContactItem icon={<AtSign />} value={partner.handle} />
            <ContactItem icon={<Mail />} value={partner.email} />
            <ContactItem icon={<Phone />} value={partner.phone} />
            <ContactItem icon={<IdCard />} value={partner.document} />
          </div>

          <p className="text-xs text-muted-foreground">
            Parceiro desde {formatDate(partner.createdAt)}
          </p>
        </div>
      </div>

      <PartnerFormDialog
        partner={partner}
        trigger={
          <Button variant="outline" className="shrink-0">
            <Pencil aria-hidden />
            Editar
          </Button>
        }
      />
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
