import { TableShell } from '@/components/shared/data-table-shell';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';

const METRICS = Array.from({ length: 4 }, (_, index) => index);
const ROWS = Array.from({ length: 4 }, (_, index) => index);

export default function PayoutsLoading() {
  return (
    <div>
      <div className="mb-6 flex flex-col gap-4 border-b pb-5 sm:flex-row sm:items-end sm:justify-between lg:mb-8">
        <div className="space-y-2.5">
          <Skeleton className="h-7 w-40" />
          <Skeleton className="h-4 w-96" />
        </div>
        <div className="flex items-center gap-2">
          <Skeleton className="h-9 w-52" />
          <Skeleton className="h-9 w-28" />
        </div>
      </div>

      <Skeleton className="mb-6 h-9 w-72 rounded-lg" />

      <div className="mb-6 grid gap-4 *:min-w-0 sm:grid-cols-2 xl:grid-cols-4">
        {METRICS.map((metric) => (
          <Card key={metric} className="gap-4 py-5">
            <CardHeader className="px-5">
              <Skeleton className="h-3 w-28" />
            </CardHeader>
            <CardContent className="space-y-2.5 px-5">
              <Skeleton className="h-8 w-32" />
              <Skeleton className="h-4 w-24" />
            </CardContent>
          </Card>
        ))}
      </div>

      <TableShell>
        <div className="divide-y">
          {ROWS.map((row) => (
            <div key={row} className="flex items-center justify-between gap-6 p-4">
              <Skeleton className="h-4 w-40" />
              <Skeleton className="h-4 w-12" />
              <Skeleton className="h-4 w-24" />
              <Skeleton className="h-4 w-24" />
              <Skeleton className="h-4 w-20" />
              <Skeleton className="h-8 w-40 rounded-md" />
            </div>
          ))}
        </div>
      </TableShell>
    </div>
  );
}
