import { useTable, type RowData } from '@tanstack/react-table'

import { features } from '@/components/app/data-table-columns'

type Columns<TData extends RowData> = Parameters<typeof useTable<typeof features, TData>>[0]['columns']

/**
 * A DataTable whose rows are one server page (Laravel paginate). Sorting is off because it would only
 * sort the visible page; paging is driven by the URL via `onPageChange`.
 */
export function useServerTable<TData extends RowData>({
  columns,
  data,
  total,
  page,
  perPage,
  onPageChange,
  getRowId,
}: {
  columns: Columns<TData>
  data: TData[]
  total: number
  page: number
  perPage: number
  onPageChange: (page: number, perPage: number) => void
  getRowId?: (row: TData) => string
}) {
  const pagination = { pageIndex: page - 1, pageSize: perPage }

  return useTable({
    features,
    columns,
    data,
    getRowId,
    enableSorting: false,
    manualPagination: true,
    rowCount: total,
    state: { pagination },
    onPaginationChange: (updater) => {
      const next = typeof updater === 'function' ? updater(pagination) : updater
      // Changing the page size goes back to the first page.
      onPageChange(next.pageSize !== perPage ? 1 : next.pageIndex + 1, next.pageSize)
    },
  })
}
