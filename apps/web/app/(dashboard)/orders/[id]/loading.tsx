import { TableShell } from '@/components/shared/data-table-shell';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';

const ITEMS = Array.from({ length: 3 }, (_, index) => index);
const CARDS = Array.from({ length: 3 }, (_, index) => index);

export default function OrderDetailLoading() {
  return (
    <div>
      <Skeleton className="mb-4 h-4 w-20" />

      <div className="mb-6 flex flex-col gap-4 border-b pb-5 sm:flex-row sm:items-end sm:justify-between lg:mb-8">
        <div className="space-y-2.5">
          <Skeleton className="h-7 w-44" />
          <Skeleton className="h-4 w-56" />
        </div>
        <div className="flex flex-wrap gap-2">
          <Skeleton className="h-5 w-24 rounded-md" />
          <Skeleton className="h-5 w-20 rounded-md" />
          <Skeleton className="h-5 w-20 rounded-md" />
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start xl:grid-cols-[minmax(0,1fr)_22rem]">
        <TableShell>
          <div className="space-y-4 p-4">
            {ITEMS.map((item) => (
              <div key={item} className="flex items-center justify-between gap-6">
                <div className="min-w-0 flex-1 space-y-2">
                  <Skeleton className="h-4 w-2/3" />
                  <Skeleton className="h-3 w-1/3" />
                </div>
                <Skeleton className="h-4 w-10" />
                <Skeleton className="h-4 w-20" />
                <Skeleton className="h-4 w-24" />
              </div>
            ))}
          </div>
          <div className="border-t bg-muted/20 px-4 py-4 sm:px-6">
            <div className="ml-auto w-full max-w-xs space-y-3">
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-6 w-full" />
            </div>
          </div>
        </TableShell>

        <div className="space-y-6">
          {CARDS.map((card) => (
            <Card key={card} className="gap-4 py-5">
              <CardHeader className="px-5">
                <Skeleton className="h-4 w-24" />
              </CardHeader>
              <CardContent className="space-y-3 px-5">
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-4/5" />
                <Skeleton className="h-4 w-3/5" />
              </CardContent>
            </Card>
          ))}
        </div>
      </div>
    </div>
  );
}
