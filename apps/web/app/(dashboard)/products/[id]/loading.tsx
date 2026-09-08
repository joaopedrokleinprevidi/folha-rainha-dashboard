import { Skeleton } from '@/components/ui/skeleton';

const VARIANT_ROWS = Array.from({ length: 4 }, (_, index) => index);
const SUMMARY_ROWS = Array.from({ length: 6 }, (_, index) => index);

export default function ProductDetailLoading() {
  return (
    <>
      <Skeleton className="mb-4 h-4 w-24" />

      <div className="mb-6 flex flex-col gap-4 border-b pb-5 sm:flex-row sm:items-end sm:justify-between lg:mb-8">
        <div className="space-y-2">
          <Skeleton className="h-7 w-72 max-w-full" />
          <Skeleton className="h-4 w-52" />
        </div>
        <div className="flex gap-2">
          <Skeleton className="h-6 w-16 rounded-md" />
          <Skeleton className="h-8 w-36" />
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
        <div className="space-y-6">
          <Skeleton className="aspect-[4/3] w-full rounded-xl" />
          <div className="space-y-5 rounded-xl border bg-card p-6 shadow-xs">
            <Skeleton className="h-5 w-48" />
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-32 w-full" />
            <Skeleton className="h-9 w-56" />
            <Skeleton className="h-9 w-40" />
          </div>
        </div>

        <div className="space-y-6">
          <div className="space-y-4 rounded-xl border bg-card p-6 shadow-xs">
            <Skeleton className="h-5 w-24" />
            {SUMMARY_ROWS.map((row) => (
              <div key={row} className="flex items-center justify-between gap-6">
                <Skeleton className="h-4 w-24" />
                <Skeleton className="h-4 w-28" />
              </div>
            ))}
          </div>
          <div className="space-y-4 rounded-xl border bg-card p-6 shadow-xs">
            <Skeleton className="h-5 w-32" />
            <div className="grid grid-cols-2 gap-4">
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-full" />
            </div>
          </div>
        </div>
      </div>

      <div className="mt-6 overflow-hidden rounded-xl border bg-card shadow-xs">
        <div className="space-y-2 p-6">
          <Skeleton className="h-5 w-28" />
          <Skeleton className="h-4 w-64" />
        </div>
        <div className="divide-y border-t">
          {VARIANT_ROWS.map((row) => (
            <div key={row} className="flex items-center justify-between gap-4 px-6 py-4">
              <Skeleton className="h-4 w-40" />
              <Skeleton className="hidden h-4 w-24 sm:block" />
              <Skeleton className="h-4 w-20" />
              <Skeleton className="hidden h-4 w-20 md:block" />
              <Skeleton className="hidden h-5 w-24 rounded-md lg:block" />
            </div>
          ))}
        </div>
      </div>
    </>
  );
}
