import { TableShell, TableToolbar } from '@/components/shared/data-table-shell';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

const ROWS = Array.from({ length: 5 }, (_, index) => index);

export default function CouponsLoading() {
  return (
    <div>
      <div className="mb-6 flex flex-col gap-4 border-b pb-5 sm:flex-row sm:items-end sm:justify-between lg:mb-8">
        <div className="space-y-2.5">
          <Skeleton className="h-7 w-32" />
          <Skeleton className="h-4 w-72" />
        </div>
      </div>

      <Skeleton className="mb-6 h-9 w-72 rounded-lg" />
      <Skeleton className="mb-6 h-36 w-full rounded-xl" />

      <TableShell>
        <TableToolbar>
          <Skeleton className="h-9 w-full sm:max-w-xs" />
          <Skeleton className="h-8 w-56" />
        </TableToolbar>

        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>Código</TableHead>
              <TableHead>Desconto</TableHead>
              <TableHead>Parceiro</TableHead>
              <TableHead>Base da comissão</TableHead>
              <TableHead className="text-right">Comissão</TableHead>
              <TableHead className="text-right">Usos</TableHead>
              <TableHead className="text-right">Receita gerada</TableHead>
              <TableHead className="text-right">Desconto dado</TableHead>
              <TableHead className="text-right">Comissão acumulada</TableHead>
              <TableHead>Validade</TableHead>
              <TableHead className="text-right">Editar</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {ROWS.map((row) => (
              <TableRow key={row} className="hover:bg-transparent">
                <TableCell>
                  <Skeleton className="h-5 w-28 rounded-md" />
                </TableCell>
                <TableCell>
                  <Skeleton className="h-4 w-20" />
                </TableCell>
                <TableCell>
                  <Skeleton className="h-4 w-32" />
                </TableCell>
                <TableCell>
                  <Skeleton className="h-4 w-32" />
                </TableCell>
                <TableCell>
                  <Skeleton className="ml-auto h-4 w-12" />
                </TableCell>
                <TableCell>
                  <Skeleton className="ml-auto h-4 w-10" />
                </TableCell>
                <TableCell>
                  <Skeleton className="ml-auto h-4 w-24" />
                </TableCell>
                <TableCell>
                  <Skeleton className="ml-auto h-4 w-20" />
                </TableCell>
                <TableCell>
                  <Skeleton className="ml-auto h-4 w-24" />
                </TableCell>
                <TableCell>
                  <Skeleton className="h-4 w-28" />
                </TableCell>
                <TableCell>
                  <Skeleton className="ml-auto size-8 rounded-md" />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>

        <div className="flex items-center justify-between border-t px-4 py-3">
          <Skeleton className="h-4 w-40" />
          <Skeleton className="h-8 w-48" />
        </div>
      </TableShell>
    </div>
  );
}
