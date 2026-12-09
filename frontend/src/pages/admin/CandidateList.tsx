import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  DotsThreeIcon,
  FileTextIcon,
  MagnifyingGlassIcon,
  PencilSimpleIcon,
  PlayIcon,
  PlusIcon,
  TrashIcon,
  UserListIcon,
  XIcon,
} from '@phosphor-icons/react'

import { PageHeader } from '@/components/app/app-layout'
import { Can } from '@/components/app/can'
import { BulkGenerateDialog } from '@/components/app/bulk-generate-dialog'
import { ConfirmDialog } from '@/components/app/confirm-dialog'
import { DataTable } from '@/components/app/data-table'
import { columnHelper } from '@/components/app/data-table-columns'
import { ErrorAlert, Loading, StatusBadge } from '@/components/app/shared'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { useDebounce } from '@/hooks/useDebounce'
import { useListParams } from '@/hooks/use-list-params'
import { usePeopleMeta } from '@/hooks/use-people-meta'
import { useServerTable } from '@/hooks/use-server-table'
import { errorMessage } from '@/lib/errors'
import { toast } from '@/lib/toast'
import { EMPLOYMENT_STATUSES, type Page, type Person } from '@/lib/types'
import { formatMarks } from '@/lib/utils'
import api from '@/services/api'

const helper = columnHelper<Person>()

export default function CandidateList() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const meta = usePeopleMeta()
  const [deleting, setDeleting] = useState<Person | null>(null)
  // Selection survives paging and filtering, so a whole department can be picked for a test round.
  const [selected, setSelected] = useState<Map<number, Person>>(new Map())
  const [generating, setGenerating] = useState(false)
  const { filters, page, perPage, setFilter, setPage, clear, hasFilters } = useListParams(
    ['search', 'employment_status', 'department'] as const,
  )
  const search = useDebounce(filters.search, 300)

  const query = useQuery({
    queryKey: ['candidates', page, perPage, search, filters.employment_status, filters.department],
    queryFn: async () =>
      (
        await api.get<Page<Person>>('/candidates', {
          params: {
            page,
            per_page: perPage,
            search: search || undefined,
            employment_status: filters.employment_status || undefined,
            department: filters.department || undefined,
          },
        })
      ).data,
    placeholderData: keepPreviousData,
  })

  const remove = useMutation({
    mutationFn: (id: number) => api.delete(`/candidates/${id}`),
    onSuccess: (_, id) => {
      queryClient.invalidateQueries({ queryKey: ['candidates'] })
      setSelected((prev) => {
        const next = new Map(prev)
        next.delete(id)
        return next
      })
      toast.success('Person deleted')
    },
    onError: (e) => toast.error(errorMessage(e)),
  })

  const rows = useMemo(() => query.data?.data ?? [], [query.data])
  const pageAllSelected = rows.length > 0 && rows.every((r) => selected.has(r.id))
  const pageSomeSelected = rows.some((r) => selected.has(r.id))

  const toggle = (person: Person, on: boolean) =>
    setSelected((prev) => {
      const next = new Map(prev)
      if (on) next.set(person.id, person)
      else next.delete(person.id)
      return next
    })

  const columns = useMemo(
    () =>
      helper.columns([
        helper.display({
          id: 'select',
          meta: { mobile: 'select', className: 'w-8' },
          header: () => (
            <Checkbox
              checked={pageAllSelected}
              indeterminate={pageSomeSelected && !pageAllSelected}
              onCheckedChange={(on) => rows.forEach((r) => toggle(r, on === true))}
              aria-label="Select everyone on this page"
            />
          ),
          cell: ({ row }) => (
            <Checkbox
              checked={selected.has(row.original.id)}
              onCheckedChange={(on) => toggle(row.original, on === true)}
              onClick={(e) => e.stopPropagation()}
              aria-label={`Select ${row.original.name}`}
            />
          ),
        }),
        helper.accessor('name', {
          header: 'Name',
          meta: { mobile: 'title' },
          cell: (info) => {
            const p = info.row.original
            return (
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="truncate font-medium">{p.name}</span>
                  {p.cv_path && (
                    <span title="CV on file">
                      <FileTextIcon className="size-3.5 text-muted-foreground" />
                    </span>
                  )}
                </div>
                <div className="truncate text-xs text-muted-foreground">{[p.designation, p.department].filter(Boolean).join(' · ') || '—'}</div>
              </div>
            )
          },
        }),
        helper.accessor('employee_id', {
          header: 'Employee ID',
          cell: (info) => (info.getValue() ? <span className="font-mono text-xs">{info.getValue()}</span> : <span className="text-muted-foreground">—</span>),
        }),
        helper.accessor('employment_status', {
          header: 'Status',
          meta: { mobile: 'subtitle' },
          cell: (info) => <StatusBadge status={info.getValue()} />,
        }),
        helper.accessor('phone', {
          header: 'Contact',
          cell: (info) => {
            const p = info.row.original
            if (!p.email && !p.phone && !p.cnic) return <span className="text-muted-foreground">—</span>
            return (
              <div className="min-w-0 text-xs">
                {p.phone && <div>{p.phone}</div>}
                {p.email && <div className="truncate text-muted-foreground">{p.email}</div>}
                {p.cnic && <div className="font-mono text-muted-foreground">{p.cnic}</div>}
              </div>
            )
          },
        }),
        helper.accessor('tests_count', {
          header: 'Tests',
          meta: { align: 'right' },
          cell: (info) => <span className="tabular-nums">{info.getValue() ?? 0}</span>,
        }),
        helper.accessor('excel_score', {
          header: 'Excel',
          meta: { align: 'right' },
          cell: (info) =>
            info.getValue() !== null ? <span className="tabular-nums">{formatMarks(info.getValue())} / 20</span> : <span className="text-muted-foreground">—</span>,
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
                  <DropdownMenuItem onClick={() => navigate(`/admin/tests/new?candidate=${row.original.id}`)}>
                    <PlayIcon /> Create test
                  </DropdownMenuItem>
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
    [navigate, rows, selected, pageAllSelected, pageSomeSelected],
  )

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
      <PageHeader
        title="People"
        description="Job candidates and employees. Select people to issue them tests in one go; open someone to see their tests, hire or confirm them, or link past tests."
      >
        <Can perm="manage">
        <Button size="sm" variant="outline" nativeButton={false} render={<Link to="/admin/candidates/bulk-update" />}>
          <UserListIcon /> Bulk add / update
        </Button>
        <Button size="sm" nativeButton={false} render={<Link to="/admin/candidates/new" />}>
          <PlusIcon /> Add person
        </Button>
        </Can>
      </PageHeader>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:w-80">
          <MagnifyingGlassIcon className="absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            className="pl-7"
            placeholder="Name, employee ID (old or new), phone, email or CNIC"
            aria-label="Search people"
            value={filters.search}
            onChange={(e) => setFilter('search', e.target.value)}
          />
        </div>
        <NativeSelect aria-label="Status" value={filters.employment_status} onChange={(e) => setFilter('employment_status', e.target.value)}>
          <NativeSelectOption value="">Everyone</NativeSelectOption>
          {EMPLOYMENT_STATUSES.map((s) => (
            <NativeSelectOption key={s.value} value={s.value}>
              {s.plural}
            </NativeSelectOption>
          ))}
        </NativeSelect>
        <NativeSelect aria-label="Department" value={filters.department} onChange={(e) => setFilter('department', e.target.value)}>
          <NativeSelectOption value="">All departments</NativeSelectOption>
          {meta.data?.departments.map((d) => (
            <NativeSelectOption key={d} value={d}>
              {d}
            </NativeSelectOption>
          ))}
        </NativeSelect>
        {hasFilters && (
          <Button variant="ghost" size="sm" onClick={clear}>
            Clear filters
          </Button>
        )}
      </div>

      {selected.size > 0 && (
        <div className="sticky top-12 z-10 mb-3 flex flex-wrap items-center gap-2 rounded-md border border-primary/30 bg-primary/5 px-3 py-2 text-sm backdrop-blur">
          <span>
            <span className="font-medium">{selected.size}</span> selected
          </span>
          <Can perm="manage">
            <Button size="sm" onClick={() => setGenerating(true)}>
              <PlayIcon /> Generate tests
            </Button>
          </Can>
          <Button size="sm" variant="ghost" onClick={() => setSelected(new Map())}>
            <XIcon /> Clear selection
          </Button>
        </div>
      )}

      <ErrorAlert error={query.error} />
      {query.isPending ? (
        <Loading />
      ) : (
        <DataTable
          table={table}
          total={query.data?.meta.total}
          onRowClick={(c) => navigate(`/admin/candidates/${c.id}`)}
          emptyMessage={hasFilters ? 'No one matches the filters.' : 'No people yet — add one with “Add person”.'}
        />
      )}

      {generating && (
        <BulkGenerateDialog
          people={[...selected.values()]}
          onClose={(done) => {
            setGenerating(false)
            if (done) setSelected(new Map())
          }}
        />
      )}

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={`Delete ${deleting?.name ?? 'person'}?`}
        description="Their CV and employee ID history are deleted too. Tests already taken keep the name they were issued under. This cannot be undone."
        confirmLabel="Delete"
        destructive
        onConfirm={() => deleting && remove.mutate(deleting.id)}
      />
    </>
  )
}
