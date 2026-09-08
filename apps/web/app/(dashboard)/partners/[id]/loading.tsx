import { TableShell } from '@/components/shared/data-table-shell';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';

const METRICS = Array.from({ length: 4 }, (_, index) => index);
const MONTHS = Array.from({ length: 3 }, (_, index) => index);
const ENTRIES = Array.from({ length: 6 }, (_, index) => index);

export default function PartnerDetailLoading() {
  return (
    <div>
      <Skeleton className="mb-4 h-4 w-24" />

      <div className="mb-6 flex flex-col gap-5 border-b pb-6 sm:flex-row sm:items-start sm:justify-between lg:mb-8">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
          <Skeleton className="size-14 shrink-0 rounded-full" />
          <div className="space-y-2.5">
            <Skeleton className="h-7 w-56" />
            <Skeleton className="h-4 w-72" />
            <Skeleton className="h-3 w-40" />
          </div>
        </div>
        <Skeleton className="h-9 w-24" />
      </div>

      <div className="grid gap-4 *:min-w-0 sm:grid-cols-2 xl:grid-cols-4">
        {METRICS.map((metric) => (
          <Card key={metric} className="gap-4 py-5">
            <CardHeader className="px-5">
              <Skeleton className="h-3 w-28" />
            </CardHeader>
            <CardContent className="space-y-2.5 px-5">
              <Skeleton className="h-8 w-32" />
              <Skeleton className="h-4 w-20" />
            </CardContent>
          </Card>
        ))}
      </div>

      <Card className="mt-8">
        <CardHeader className="border-b">
          <Skeleton className="h-4 w-40" />
          <Skeleton className="h-3 w-72" />
        </CardHeader>
        <CardContent className="space-y-4">
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
        </CardContent>
      </Card>

      <div className="mt-8">
        <Skeleton className="mb-4 h-5 w-48" />
        <TableShell>
          <div className="divide-y">
            {MONTHS.map((month) => (
              <div key={month} className="flex items-center justify-between gap-6 p-4">
                <Skeleton className="h-4 w-32" />
                <Skeleton className="h-4 w-16" />
                <Skeleton className="h-4 w-24" />
                <Skeleton className="h-8 w-44 rounded-md" />
              </div>
            ))}
          </div>
        </TableShell>
      </div>

      <div className="mt-8">
        <Skeleton className="mb-4 h-5 w-52" />
        <TableShell>
          <div className="divide-y">
            {ENTRIES.map((entry) => (
              <div key={entry} className="flex items-center justify-between gap-6 p-4">
                <Skeleton className="h-4 w-14" />
                <Skeleton className="h-4 w-20" />
                <Skeleton className="h-4 w-32" />
                <Skeleton className="h-5 w-24 rounded-md" />
                <Skeleton className="h-4 w-20" />
                <Skeleton className="h-5 w-20 rounded-md" />
              </div>
            ))}
          </div>
        </TableShell>
      </div>
    </div>
  );
}
