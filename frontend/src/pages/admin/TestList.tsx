import { useMemo } from 'react'
import { Link, useNavigate } from 'react-router'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { MagnifyingGlassIcon, PlusIcon, UsersThreeIcon } from '@phosphor-icons/react'

import { PageHeader } from '@/components/app/app-layout'
import { Can } from '@/components/app/can'
import { CopyButton } from '@/components/app/copy-button'
import { DataTable } from '@/components/app/data-table'
import { LeftTestBadge } from '@/components/app/left-test-badge'
import { TestIdLink } from '@/components/app/test-id-link'
import { columnHelper } from '@/components/app/data-table-columns'
import { ErrorAlert, Loading, StatusBadge } from '@/components/app/shared'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { useDebounce } from '@/hooks/useDebounce'
import { useListParams } from '@/hooks/use-list-params'
import { useServerTable } from '@/hooks/use-server-table'
import { formatDateTime } from '@/lib/utils'
import api from '@/services/api'

interface Test {
  id: number
  test_id: string
  title: string | null
  candidate_name: string
  candidate_cnic: string
  duration_minutes: number
  total_marks: number
  status: string
  created_at: string
  expires_at: string | null
  left_test_count?: number
}

interface Page<T> {
  data: T[]
  meta: { total: number; last_page: number }
}

const STATUSES = [
  ['ready', 'Ready'],
  ['in_progress', 'In progress'],
  ['pending_review', 'Pending review'],
  ['completed', 'Completed'],
  ['expired', 'Expired'],
] as const

const helper = columnHelper<Test>()

const columns = helper.columns([
  helper.accessor('candidate_name', {
    header: 'Candidate',
    meta: { mobile: 'title' },
    cell: (info) => (
      <div className="min-w-0">
        <div className="truncate font-medium">{info.getValue()}</div>
        <div className="truncate text-xs text-muted-foreground">{[info.row.original.title, info.row.original.candidate_cnic].filter(Boolean).join(' · ')}</div>
      </div>
    ),
  }),
  helper.accessor('test_id', {
    header: 'Test ID',
    cell: (info) => (
      <span className="inline-flex items-center gap-1">
        <TestIdLink id={info.row.original.id} testId={info.getValue()} />
        <LeftTestBadge count={info.row.original.left_test_count} />
        <CopyButton value={info.getValue()} label="Copy test ID" />
      </span>
    ),
  }),
  helper.accessor('duration_minutes', {
    header: 'Duration',
    meta: { align: 'right' },
    cell: (info) => <span className="tabular-nums">{info.getValue()} min</span>,
  }),
  helper.accessor('created_at', { header: 'Created', cell: (info) => formatDateTime(info.getValue()) }),
  helper.accessor('expires_at', {
    header: 'Start by / ends',
    cell: (info) => formatDateTime(info.getValue()),
  }),
  helper.accessor('status', {
    header: 'Status',
    meta: { mobile: 'subtitle' },
    cell: (info) => <StatusBadge status={info.getValue()} />,
  }),
])

export default function TestList() {
  const navigate = useNavigate()
  const { filters, page, perPage, setFilter, setPage, clear, hasFilters } = useListParams(['status', 'search'] as const)
  const search = useDebounce(filters.search, 300)

  const query = useQuery({
    queryKey: ['tests', page, perPage, filters.status, search],
    queryFn: async () =>
      (
        await api.get<Page<Test>>('/tests', {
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
    getRowId: (t) => String(t.id),
  })

  return (
    <>
      <PageHeader
        title="Tests"
        description="Every test issued to a candidate. Click a test to see it — including live progress while the candidate is answering."
      >
        <Can perm="manage">
          <Button size="sm" variant="outline" nativeButton={false} render={<Link to="/admin/tests/bulk" />}>
            <UsersThreeIcon /> Bulk issue
          </Button>
          <Button size="sm" nativeButton={false} render={<Link to="/admin/tests/new" />}>
            <PlusIcon /> Create test
          </Button>
        </Can>
      </PageHeader>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:w-80">
          <MagnifyingGlassIcon className="absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            className="pl-7"
            placeholder="Name, CNIC or Test ID"
            aria-label="Search tests"
            value={filters.search}
            onChange={(e) => setFilter('search', e.target.value)}
          />
        </div>
        <NativeSelect aria-label="Status" value={filters.status} onChange={(e) => setFilter('status', e.target.value)}>
          <NativeSelectOption value="">All statuses</NativeSelectOption>
          {STATUSES.map(([value, label]) => (
            <NativeSelectOption key={value} value={value}>
              {label}
            </NativeSelectOption>
          ))}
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
          onRowClick={(t) => navigate(`/admin/tests/${t.id}`)}
          emptyMessage={hasFilters ? 'No test matches the filters.' : 'No tests yet — create one with “Create test”.'}
        />
      )}
    </>
  )
}
