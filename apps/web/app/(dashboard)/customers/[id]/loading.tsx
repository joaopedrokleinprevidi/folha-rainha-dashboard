import { TableShell } from '@/components/shared/data-table-shell';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';

const METRICS = Array.from({ length: 4 }, (_, index) => index);
const ROWS = Array.from({ length: 5 }, (_, index) => index);

export default function CustomerDetailLoading() {
  return (
    <div>
      <Skeleton className="mb-4 h-4 w-20" />

      <div className="mb-6 flex flex-col gap-5 border-b pb-6 sm:flex-row sm:items-center lg:mb-8">
        <Skeleton className="size-14 shrink-0 rounded-full" />
        <div className="space-y-2.5">
          <Skeleton className="h-7 w-56" />
          <Skeleton className="h-4 w-80" />
          <Skeleton className="h-3 w-40" />
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {METRICS.map((metric) => (
          <Card key={metric} className="gap-4 py-5">
            <CardHeader className="px-5">
              <Skeleton className="h-3 w-24" />
            </CardHeader>
            <CardContent className="space-y-2.5 px-5">
              <Skeleton className="h-8 w-32" />
              <Skeleton className="h-4 w-20" />
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="mt-8">
        <Skeleton className="mb-4 h-5 w-48" />
        <TableShell>
          <div className="divide-y">
            {ROWS.map((row) => (
              <div key={row} className="flex items-center justify-between gap-6 p-4">
                <Skeleton className="h-4 w-16" />
                <Skeleton className="h-4 w-28" />
                <Skeleton className="h-5 w-24 rounded-md" />
                <Skeleton className="h-5 w-20 rounded-md" />
                <Skeleton className="h-4 w-20" />
              </div>
            ))}
          </div>
        </TableShell>
      </div>
    </div>
  );
}
