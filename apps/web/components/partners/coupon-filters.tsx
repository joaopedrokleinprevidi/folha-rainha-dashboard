'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { X } from 'lucide-react';

import type { PartnerOption } from '@/components/partners/coupon-commission-dialog';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { cn } from '@/lib/utils';

const ALL = 'all';
/** The API only narrows on `true`; anything else leaves every coupon in. */
const WITH_COMMISSION = 'true';

/** Both filters write straight into the URL, so a filtered view is shareable. */
export function CouponFilters({ partners }: { partners: PartnerOption[] }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const partnerId = searchParams.get('partnerId') ?? ALL;
  const withCommission = searchParams.get('withCommission') === WITH_COMMISSION;
  const hasFilters =
    partnerId !== ALL || withCommission || Boolean(searchParams.get('search'));

  function apply(patch: Record<string, string | null>) {
    const params = new URLSearchParams(searchParams.toString());
    for (const [key, value] of Object.entries(patch)) {
      if (value === null) {
        params.delete(key);
      } else {
        params.set(key, value);
      }
    }
    // A narrower list makes the current page number meaningless.
    params.delete('page');
    const query = params.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  }

  const selectedPartner = partners.find((partner) => partner.id === partnerId);

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Select
        value={partnerId}
        onValueChange={(value) => apply({ partnerId: value === ALL ? null : value })}
      >
        <SelectTrigger
          size="sm"
          aria-label="Filtrar por parceiro"
          className={cn('w-48', partnerId !== ALL && 'border-primary/40 text-foreground')}
        >
          {/* Children keep the trigger short: a partner name can be much longer
              than the control that has to hold it. */}
          <SelectValue className="min-w-0">
            <span className="truncate">{selectedPartner?.name ?? 'Todos os parceiros'}</span>
          </SelectValue>
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL}>Todos os parceiros</SelectItem>
          {partners.map((partner) => (
            <SelectItem key={partner.id} value={partner.id}>
              {partner.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      <Button
        type="button"
        variant={withCommission ? 'secondary' : 'outline'}
        size="sm"
        aria-pressed={withCommission}
        onClick={() => apply({ withCommission: withCommission ? null : WITH_COMMISSION })}
      >
        Só com comissão
      </Button>

      {hasFilters ? (
        <Button
          variant="ghost"
          size="sm"
          onClick={() => apply({ search: null, partnerId: null, withCommission: null })}
        >
          <X />
          Limpar
        </Button>
      ) : null}
    </div>
  );
}
