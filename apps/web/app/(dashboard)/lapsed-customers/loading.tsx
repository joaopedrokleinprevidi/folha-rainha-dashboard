import { OperationsListSkeleton } from '@/components/operations/operations-skeletons';

export default function LapsedCustomersLoading() {
  return <OperationsListSkeleton cards={3} rows={8} />;
}
