import { Skeleton } from '@/components/ui/skeleton';

const CARDS = Array.from({ length: 4 }, (_, index) => index);
const ROWS = Array.from({ length: 8 }, (_, index) => index);

export default function InventoryLoading() {
  return (
    <>
      <div className="mb-6 flex flex-col gap-4 border-b pb-5 sm:flex-row sm:items-end sm:justify-between lg:mb-8">
        <div className="space-y-2">
          <Skeleton className="h-7 w-36" />
          <Skeleton className="h-4 w-96 max-w-full" />
        </div>
        <Skeleton className="h-8 w-32" />
      </div>

      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {CARDS.map((card) => (
          <div key={card} className="space-y-3 rounded-xl border bg-card px-5 py-5 shadow-xs">
            <Skeleton className="h-3.5 w-28" />
            <Skeleton className="h-8 w-24" />
            <Skeleton className="h-3.5 w-20" />
          </div>
        ))}
      </div>

      <div className="overflow-hidden rounded-xl border bg-card shadow-xs">
        <div className="flex flex-col gap-3 border-b px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <Skeleton className="h-9 w-full sm:w-72" />
          <Skeleton className="h-9 w-full sm:w-80" />
        </div>

        <div className="divide-y">
          {ROWS.map((row) => (
            <div key={row} className="flex items-center gap-4 px-4 py-3.5">
              <Skeleton className="size-10 shrink-0 rounded-lg" />
              <Skeleton className="h-4 w-48 max-w-full flex-1" />
              <Skeleton className="hidden h-4 w-20 sm:block" />
              <Skeleton className="hidden h-4 w-24 md:block" />
              <Skeleton className="hidden h-4 w-20 lg:block" />
              <Skeleton className="h-8 w-28 rounded-md" />
              <Skeleton className="hidden h-5 w-24 rounded-md xl:block" />
            </div>
          ))}
        </div>

        <div className="flex items-center justify-between border-t px-4 py-3">
          <Skeleton className="h-4 w-40" />
          <Skeleton className="h-8 w-52" />
        </div>
      </div>
    </>
  );
}
