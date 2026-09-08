import { OperationsHeaderSkeleton } from '@/components/operations/operations-skeletons';
import { Skeleton } from '@/components/ui/skeleton';

const PANELS = [
  { rows: 7, key: 'lines' },
  { rows: 5, key: 'orders' },
];

export default function PickingLoading() {
  return (
    <>
      <OperationsHeaderSkeleton />

      <div className="grid items-start gap-6 *:min-w-0 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        {PANELS.map((panel) => (
          <div key={panel.key} className="rounded-xl border bg-card py-6 shadow-xs">
            <div className="space-y-2 px-6 pb-4">
              <Skeleton className="h-4 w-28" />
              <Skeleton className="h-3.5 w-44" />
            </div>
            <div className="divide-y border-t">
              {Array.from({ length: panel.rows }, (_, index) => (
                <div key={index} className="flex items-center gap-3 px-4 py-4">
                  <Skeleton className="size-5 shrink-0 rounded" />
                  <Skeleton className="size-10 shrink-0 rounded-lg" />
                  <Skeleton className="h-4 w-40 max-w-full flex-1" />
                  <Skeleton className="h-6 w-10" />
                  <Skeleton className="hidden h-5 w-24 sm:block" />
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </>
  );
}
