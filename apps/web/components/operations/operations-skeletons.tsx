import { Skeleton } from '@/components/ui/skeleton';

/**
 * The loading shape every operational list shares: a header, a row of summary
 * cards and a table. Written once so the four `loading.tsx` files cannot drift
 * from the pages they stand in for — a skeleton that does not match its screen
 * is worse than no skeleton, because the layout jumps when the data lands.
 */
interface OperationsListSkeletonProps {
  cards?: number;
  rows?: number;
  /** The toolbar carries controls on some screens and only a caption on others. */
  toolbar?: boolean;
}

export function OperationsListSkeleton({
  cards = 3,
  rows = 8,
  toolbar = true,
}: OperationsListSkeletonProps) {
  return (
    <>
      <OperationsHeaderSkeleton />

      {cards > 0 ? (
        <div
          className={
            cards >= 3
              ? 'mb-6 grid gap-4 *:min-w-0 sm:grid-cols-2 xl:grid-cols-3'
              : 'mb-6 grid gap-4 *:min-w-0 sm:grid-cols-2'
          }
        >
          {Array.from({ length: cards }, (_, index) => (
            <div key={index} className="space-y-3 rounded-xl border bg-card px-5 py-5 shadow-xs">
              <Skeleton className="h-3.5 w-28" />
              <Skeleton className="h-8 w-24" />
              <Skeleton className="h-3.5 w-20" />
            </div>
          ))}
        </div>
      ) : null}

      <div className="overflow-hidden rounded-xl border bg-card shadow-xs">
        {toolbar ? (
          <div className="flex flex-col gap-3 border-b px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            <Skeleton className="h-8 w-full sm:w-64" />
            <Skeleton className="h-8 w-full sm:w-40" />
          </div>
        ) : null}

        <div className="divide-y">
          {Array.from({ length: rows }, (_, index) => (
            <div key={index} className="flex items-center gap-4 px-4 py-3.5">
              <Skeleton className="size-10 shrink-0 rounded-lg" />
              <Skeleton className="h-4 w-48 max-w-full flex-1" />
              <Skeleton className="hidden h-4 w-20 sm:block" />
              <Skeleton className="hidden h-4 w-24 md:block" />
              <Skeleton className="h-6 w-16" />
              <Skeleton className="hidden h-4 w-24 lg:block" />
            </div>
          ))}
        </div>
      </div>
    </>
  );
}

export function OperationsHeaderSkeleton() {
  return (
    <div className="mb-6 flex flex-col gap-4 border-b pb-5 sm:flex-row sm:items-end sm:justify-between lg:mb-8">
      <div className="space-y-2">
        <Skeleton className="h-7 w-52" />
        <Skeleton className="h-4 w-[34rem] max-w-full" />
      </div>
      <Skeleton className="h-8 w-64 max-w-full" />
    </div>
  );
}
