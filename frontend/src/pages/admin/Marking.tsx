import { useMemo } from 'react'
import { useNavigate } from 'react-router'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { ArrowRightIcon } from '@phosphor-icons/react'

import { PageHeader } from '@/components/app/app-layout'
import { Can } from '@/components/app/can'
import { DataTable } from '@/components/app/data-table'
import { TestIdLink } from '@/components/app/test-id-link'
import { columnHelper } from '@/components/app/data-table-columns'
import { ErrorAlert, Loading } from '@/components/app/shared'
import { Button } from '@/components/ui/button'
import { useListParams } from '@/hooks/use-list-params'
import { useServerTable } from '@/hooks/use-server-table'
import type { Page } from '@/lib/types'
import { formatDateTime, formatMarks } from '@/lib/utils'
import api from '@/services/api'

interface PendingTest {
  id: number
  test_id: string
  candidate_name: string
  candidate_cnic: string
  total_marks: number
  submitted_at: string | null
}

const helper = columnHelper<PendingTest>()

export default function Marking() {
  const navigate = useNavigate()
  const { page, perPage, setPage } = useListParams([] as const)

  const query = useQuery({
    queryKey: ['marking-pending', page, perPage],
    queryFn: async () =>
      (await api.get<Page<PendingTest>>('/marking/pending', { params: { page, per_page: perPage } })).data,
    placeholderData: keepPreviousData,
  })

  const columns = useMemo(
    () =>
      helper.columns([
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
          cell: (info) => <TestIdLink id={info.row.original.id} testId={info.getValue()} />,
        }),
        helper.accessor('total_marks', {
          header: 'Total marks',
          meta: { align: 'right' },
          cell: (info) => <span className="tabular-nums">{formatMarks(info.getValue())}</span>,
        }),
        helper.accessor('submitted_at', {
          header: 'Submitted',
          meta: { mobile: 'subtitle' },
          cell: (info) => formatDateTime(info.getValue()),
        }),
        helper.display({
          id: 'action',
          meta: { align: 'right', mobile: 'hide' },
          cell: ({ row }) => (
            <Can perm="mark">
              <Button size="sm" onClick={() => navigate(`/admin/marking/${row.original.id}`)}>
                Mark <ArrowRightIcon data-icon="inline-end" />
              </Button>
            </Can>
          ),
        }),
      ]),
    [navigate],
  )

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
        title="Marking"
        description="Submitted tests with descriptive answers waiting for marks. MCQs are already graded automatically."
      />
      <ErrorAlert error={query.error} />
      {query.isPending ? (
        <Loading />
      ) : (
        <DataTable
          table={table}
          total={query.data?.meta.total}
          onRowClick={(t) => navigate(`/admin/marking/${t.id}`)}
          emptyMessage="Nothing to mark — every submitted test is graded."
        />
      )}
    </>
  )
}
