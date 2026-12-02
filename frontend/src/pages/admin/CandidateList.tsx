import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { DotsThreeIcon, FileTextIcon, MagnifyingGlassIcon, PencilSimpleIcon, PlusIcon, TrashIcon } from '@phosphor-icons/react'

import { PageHeader } from '@/components/app/app-layout'
import { ConfirmDialog } from '@/components/app/confirm-dialog'
import { DataTable } from '@/components/app/data-table'
import { columnHelper } from '@/components/app/data-table-columns'
import { ErrorAlert, Loading } from '@/components/app/shared'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { useDebounce } from '@/hooks/useDebounce'
import { useListParams } from '@/hooks/use-list-params'
import { useServerTable } from '@/hooks/use-server-table'
import { errorMessage } from '@/lib/errors'
import { toast } from '@/lib/toast'
import type { Page } from '@/lib/types'
import { formatMarks } from '@/lib/utils'
import api from '@/services/api'

interface Candidate {
  id: number
  name: string
  cnic: string
  email: string | null
  phone: string | null
  cv_path: string | null
  excel_score: number | null
  tests_count: number
}

const helper = columnHelper<Candidate>()

export default function CandidateList() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [deleting, setDeleting] = useState<Candidate | null>(null)
  const { filters, page, perPage, setFilter, setPage, hasFilters } = useListParams(['search'] as const)
  const search = useDebounce(filters.search, 300)

  const query = useQuery({
    queryKey: ['candidates', page, perPage, search],
    queryFn: async () =>
      (await api.get<Page<Candidate>>('/candidates', { params: { page, per_page: perPage, search: search || undefined } })).data,
    placeholderData: keepPreviousData,
  })

  const remove = useMutation({
    mutationFn: (id: number) => api.delete(`/candidates/${id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['candidates'] })
      toast.success('Candidate deleted')
    },
    onError: (e) => toast.error(errorMessage(e)),
  })

  const columns = useMemo(
    () =>
      helper.columns([
        helper.accessor('name', {
          header: 'Name',
          meta: { mobile: 'title' },
          cell: (info) => (
            <div className="flex min-w-0 items-center gap-1.5">
              <span className="truncate font-medium">{info.getValue()}</span>
              {info.row.original.cv_path && (
                <span title="CV on file">
                  <FileTextIcon className="size-3.5 text-muted-foreground" />
                </span>
              )}
            </div>
          ),
        }),
        helper.accessor('cnic', {
          header: 'CNIC',
          meta: { mobile: 'subtitle' },
          cell: (info) => <span className="font-mono text-xs">{info.getValue()}</span>,
        }),
        helper.accessor('email', {
          header: 'Contact',
          cell: (info) => {
            const c = info.row.original
            if (!c.email && !c.phone) return <span className="text-muted-foreground">—</span>
            return (
              <div className="min-w-0">
                {c.email && <div className="truncate">{c.email}</div>}
                {c.phone && <div className="text-xs text-muted-foreground">{c.phone}</div>}
              </div>
            )
          },
        }),
        helper.accessor('tests_count', {
          header: 'Tests',
          meta: { align: 'right' },
          cell: (info) => <span className="tabular-nums">{info.getValue()}</span>,
        }),
        helper.accessor('excel_score', {
          header: 'Excel score',
          meta: { align: 'right' },
          cell: (info) =>
            info.getValue() !== null ? (
              <span className="tabular-nums">{formatMarks(info.getValue())} / 20</span>
            ) : (
              <span className="text-muted-foreground">—</span>
            ),
        }),
        helper.display({
          id: 'actions',
          meta: { align: 'right', mobile: 'hide', className: 'w-10' },
          cell: ({ row }) => (
            <div onClick={(e) => e.stopPropagation()}>
              <DropdownMenu>
                <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label={`Actions for ${row.original.name}`} />}>
                  <DotsThreeIcon weight="bold" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onClick={() => navigate(`/admin/candidates/${row.original.id}/edit`)}>
                    <PencilSimpleIcon /> Edit
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem variant="destructive" onClick={() => setDeleting(row.original)}>
                    <TrashIcon /> Delete
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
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
    getRowId: (c) => String(c.id),
  })

  return (
    <>
      <PageHeader title="Candidates" description="People you assess. Open a candidate to see their tests, CV and Excel score.">
        <Button size="sm" nativeButton={false} render={<Link to="/admin/candidates/new" />}>
          <PlusIcon /> Add candidate
        </Button>
      </PageHeader>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:w-80">
          <MagnifyingGlassIcon className="absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            className="pl-7"
            placeholder="Name, CNIC or email"
            aria-label="Search candidates"
            value={filters.search}
            onChange={(e) => setFilter('search', e.target.value)}
          />
        </div>
      </div>

      <ErrorAlert error={query.error} />
      {query.isPending ? (
        <Loading />
      ) : (
        <DataTable
          table={table}
          total={query.data?.meta.total}
          onRowClick={(c) => navigate(`/admin/candidates/${c.id}`)}
          emptyMessage={hasFilters ? 'No candidate matches the search.' : 'No candidates yet — add one with “Add candidate”.'}
        />
      )}

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={`Delete ${deleting?.name ?? 'candidate'}?`}
        description="Their CV is deleted too. Tests already issued keep the candidate's name and CNIC. This cannot be undone."
        confirmLabel="Delete"
        destructive
        onConfirm={() => deleting && remove.mutate(deleting.id)}
      />
    </>
  )
}
