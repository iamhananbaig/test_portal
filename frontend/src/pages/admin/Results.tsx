import { useMemo } from 'react'
import { useNavigate } from 'react-router'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { MagnifyingGlassIcon } from '@phosphor-icons/react'

import { PageHeader } from '@/components/app/app-layout'
import { DataTable } from '@/components/app/data-table'
import { LeftTestBadge } from '@/components/app/left-test-badge'
import { TestIdLink } from '@/components/app/test-id-link'
import { columnHelper } from '@/components/app/data-table-columns'
import { Score } from '@/components/app/score'
import { ErrorAlert, Loading, StatusBadge } from '@/components/app/shared'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { useDebounce } from '@/hooks/useDebounce'
import { useListParams } from '@/hooks/use-list-params'
import { useServerTable } from '@/hooks/use-server-table'
import type { Page } from '@/lib/types'
import { formatDateTime } from '@/lib/utils'
import api from '@/services/api'

interface Result {
  id: number
  test_id: string
  candidate_name: string
  candidate_cnic: string
  total_marks: number
  status: string
  submitted_at: string | null
  total_obtained: number | null
  is_finalized: boolean
  left_test_count?: number
}

const helper = columnHelper<Result>()

const columns = helper.columns([
  helper.accessor('candidate_name', {
    header: 'Candidate',
    meta: { mobile: 'title' },
    cell: (info) => (
      <div className="min-w-0">
        <div className="truncate font-medium">{info.getValue()}</div>
        <div className="text-xs text-muted-foreground">{info.row.original.candidate_cnic}</div>
      </div>
    ),
  }),
  helper.accessor('test_id', {
    header: 'Test ID',
    cell: (info) => (
      <span className="inline-flex items-center gap-1.5">
        <TestIdLink id={info.row.original.id} testId={info.getValue()} />
        <LeftTestBadge count={info.row.original.left_test_count} />
      </span>
    ),
  }),
  helper.accessor('total_obtained', {
    header: 'Score',
    meta: { mobile: 'subtitle' },
    cell: (info) => (
      <Score
        obtained={info.getValue()}
        total={info.row.original.total_marks}
        provisional={!info.row.original.is_finalized}
      />
    ),
  }),
  helper.accessor('submitted_at', { header: 'Submitted', cell: (info) => formatDateTime(info.getValue()) }),
  helper.accessor('status', { header: 'Status', cell: (info) => <StatusBadge status={info.getValue()} /> }),
])

export default function Results() {
  const navigate = useNavigate()
  const { filters, page, perPage, setFilter, setPage, clear, hasFilters } = useListParams(['status', 'search'] as const)
  const search = useDebounce(filters.search, 300)

  const query = useQuery({
    queryKey: ['results', page, perPage, filters.status, search],
    queryFn: async () =>
      (
        await api.get<Page<Result>>('/results', {
          params: { page, per_page: perPage, status: filters.status || undefined, search: search || undefined },
        })
      ).data,
    placeholderData: keepPreviousData,
  })

  const rows = useMemo(() => query.data?.data ?? [], [query.data])
  const table = useServerTable({
    columns,
    data: rows,
    total: query.data?.meta.total ?? 0,
    page,
    perPage,
    onPageChange: setPage,
    getRowId: (r) => String(r.id),
  })

  return (
    <>
      <PageHeader
        title="Results"
        description="Submitted tests and their scores. Pending tests show the MCQ score until the descriptive answers are marked."
      />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:w-80">
          <MagnifyingGlassIcon className="absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            className="pl-7"
            placeholder="Name, CNIC or Test ID"
            aria-label="Search results"
            value={filters.search}
            onChange={(e) => setFilter('search', e.target.value)}
          />
        </div>
        <NativeSelect aria-label="Status" value={filters.status} onChange={(e) => setFilter('status', e.target.value)}>
          <NativeSelectOption value="">All results</NativeSelectOption>
          <NativeSelectOption value="completed">Completed</NativeSelectOption>
          <NativeSelectOption value="pending_review">Pending review</NativeSelectOption>
        </NativeSelect>
        {hasFilters && (
          <Button variant="ghost" size="sm" onClick={clear}>
            Clear filters
          </Button>
        )}
      </div>

      <ErrorAlert error={query.error} />
      {query.isPending ? (
        <Loading />
      ) : (
        <DataTable
          table={table}
          total={query.data?.meta.total}
          onRowClick={(r) => navigate(`/admin/results/${r.id}`)}
          emptyMessage={hasFilters ? 'No result matches the filters.' : 'No results yet — they appear here once candidates submit.'}
        />
      )}
    </>
  )
}
