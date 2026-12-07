import {
  flexRender,
  getCoreRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
} from "@tanstack/react-table";
import { AlertCircle, ArrowDown, ArrowUp, ChevronsUpDown, SearchX } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { BELOW_MD_QUERY, useMediaQuery } from "@/lib/useMediaQuery";

import { EmptyState } from "./EmptyState";

/**
 * TanStack Table + shadcn table with sorting, client pagination, and loading / empty / no-match / error states.
 * Decision 61: with `mobileCard`, phones (below md) get a list of cards instead of the table; the states, the client
 * pager and `footer` stay the same. Without it the table renders as before (it scrolls sideways on phones).
 * @param {object} props
 * @param {import("@tanstack/react-table").ColumnDef[]} props.columns
 * @param {object[]} [props.data]
 * @param {boolean} [props.isLoading]
 * @param {boolean} [props.isError]
 * @param {() => void} [props.onRetry]
 * @param {boolean} [props.isFiltered] a search/filter is active (empty result = "no match", not "empty")
 * @param {{ title: string, description?: string, action?: React.ReactNode }} [props.empty]
 * @param {React.ReactNode} [props.footer] a server pager shown in the card's footer bar once rows have loaded
 * @param {boolean} [props.bare] the table sits inside a card: no shadow or ring of its own (and a bare empty state)
 * @param {Record<string, React.ReactNode>} [props.totals] a Total row under every page (decision 57 Reports), keyed by
 *   column id; a column without a key gets an empty cell. Table only: card mode shows no Total row.
 * @param {(row: object) => React.ReactNode} [props.mobileCard] decision 61: one row's card on phones (gets
 *   `row.original`); card mode has no sort buttons and keeps the current row order
 */
export function DataTable({ columns, data = [], isLoading, isError, onRetry, isFiltered, empty, pageSize = 10, footer, bare, totals, mobileCard }) {
  const phone = useMediaQuery(BELOW_MD_QUERY);
  const cards = phone && Boolean(mobileCard);
  const [sorting, setSorting] = useState([]);
  // TanStack Table returns functions that cannot be memoized; this is expected with useReactTable.
  // eslint-disable-next-line react-hooks/incompatible-library
  const table = useReactTable({
    data,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    initialState: { pagination: { pageSize } },
  });

  if (isError) {
    return (
      <EmptyState
        icon={AlertCircle}
        title="This list could not be loaded"
        description="Check your connection and try again."
        action={onRetry && <Button variant="secondary" onClick={onRetry}>Try again</Button>}
        bare={bare}
      />
    );
  }

  if (!isLoading && data.length === 0) {
    return isFiltered ? (
      <EmptyState icon={SearchX} title="No matches" description="Try a different search or clear the filters." bare={bare} />
    ) : (
      <EmptyState title={empty?.title ?? "Nothing here yet"} description={empty?.description} action={empty?.action} bare={bare} />
    );
  }

  const { pageIndex } = table.getState().pagination;
  const first = pageIndex * pageSize + 1;
  const last = Math.min(first + pageSize - 1, data.length);

  return (
    <div className={bare ? "overflow-hidden rounded-lg bg-card" : "overflow-hidden rounded-xl bg-card shadow-card ring-1 ring-border/80"}>
      {cards ? (
        isLoading ? (
          <ul aria-busy="true" className="divide-y divide-border">
            {Array.from({ length: 3 }, (_, i) => (
              <li key={i} className="flex flex-col gap-2 px-4 py-4">
                <Skeleton className="h-4 w-1/2" />
                <Skeleton className="h-4 w-3/4" />
              </li>
            ))}
          </ul>
        ) : (
          <ul className="divide-y divide-border">
            {table.getRowModel().rows.map((row) => (
              <li key={row.id} className="px-4 py-4">
                {mobileCard(row.original)}
              </li>
            ))}
          </ul>
        )
      ) : (
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              {table.getHeaderGroups().map((group) => (
                <TableRow key={group.id} className="bg-surface-subtle hover:bg-surface-subtle">
                  {group.headers.map((header) => {
                    const sorted = header.column.getIsSorted();
                    const SortIcon = sorted === "asc" ? ArrowUp : sorted === "desc" ? ArrowDown : ChevronsUpDown;
                    return (
                      <TableHead key={header.id} className="h-11 text-label-sm font-semibold text-heading">
                        {header.isPlaceholder ? null : header.column.getCanSort() ? (
                          <button
                            type="button"
                            className="inline-flex items-center gap-1 rounded-sm outline-none transition-colors hover:text-primary focus-visible:ring-2 focus-visible:ring-ring"
                            onClick={header.column.getToggleSortingHandler()}
                          >
                            {flexRender(header.column.columnDef.header, header.getContext())}
                            <SortIcon className="size-3.5" aria-hidden="true" />
                          </button>
                        ) : (
                          flexRender(header.column.columnDef.header, header.getContext())
                        )}
                      </TableHead>
                    );
                  })}
                </TableRow>
              ))}
            </TableHeader>
            <TableBody>
              {isLoading
                ? Array.from({ length: 5 }, (_, i) => (
                    <TableRow key={i}>
                      {columns.map((_, j) => (
                        <TableCell key={j} className="h-12">
                          <Skeleton className="h-4 w-3/4" />
                        </TableCell>
                      ))}
                    </TableRow>
                  ))
                : table.getRowModel().rows.map((row) => (
                    <TableRow key={row.id} className="h-14">
                      {row.getVisibleCells().map((cell) => (
                        <TableCell key={cell.id}>{flexRender(cell.column.columnDef.cell, cell.getContext())}</TableCell>
                      ))}
                    </TableRow>
                  ))}
            </TableBody>
            {!isLoading && totals && (
              <TableFooter>
                <TableRow className="h-12 bg-surface-subtle font-semibold text-heading hover:bg-surface-subtle">
                  {table.getVisibleLeafColumns().map((column) => (
                    <TableCell key={column.id} className="tabular">{totals[column.id] ?? ""}</TableCell>
                  ))}
                </TableRow>
              </TableFooter>
            )}
          </Table>
        </div>
      )}
      {!isLoading && data.length > pageSize && (
        <div className="flex items-center justify-between gap-2 border-t border-border/70 bg-surface-blue/60 px-4 py-3 text-body-sm text-muted-foreground">
          <span className="tabular">
            Showing {first}–{last} of {data.length}
          </span>
          <div className="flex gap-2">
            <Button variant="secondary" size="sm" onClick={() => table.previousPage()} disabled={!table.getCanPreviousPage()}>
              Previous
            </Button>
            <Button variant="secondary" size="sm" onClick={() => table.nextPage()} disabled={!table.getCanNextPage()}>
              Next
            </Button>
          </div>
        </div>
      )}
      {!isLoading && footer && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 bg-surface-blue/60 px-4 py-3 text-body-sm text-muted-foreground">
          {footer}
        </div>
      )}
    </div>
  );
}
