import { useMemo } from 'react'
import { Link, useNavigate } from 'react-router'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ImageIcon, MagnifyingGlassIcon, PlusIcon, UploadSimpleIcon } from '@phosphor-icons/react'

import { PageHeader } from '@/components/app/app-layout'
import { Can } from '@/components/app/can'
import { DataTable } from '@/components/app/data-table'
import { columnHelper } from '@/components/app/data-table-columns'
import { ErrorAlert, Loading, StatusBadge } from '@/components/app/shared'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Switch } from '@/components/ui/switch'
import { useCategories } from '@/hooks/use-categories'
import { useDebounce } from '@/hooks/useDebounce'
import { useListParams } from '@/hooks/use-list-params'
import { useServerTable } from '@/hooks/use-server-table'
import { errorMessage } from '@/lib/errors'
import { toast } from '@/lib/toast'
import type { Category, Page } from '@/lib/types'
import { formatMarks } from '@/lib/utils'
import api from '@/services/api'
import { useCan } from '@/hooks/use-can'

interface Question {
  id: number
  category_id: number
  category: Category | null
  type: 'mcq' | 'descriptive'
  text: string
  image_path: string | null
  marks: number
  is_active: boolean
  attempts_count: number | null
  correct_count: number | null
}

const helper = columnHelper<Question>()

export default function QuestionBank() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const can = useCan()
  const categories = useCategories()
  const { filters, page, perPage, setFilter, setPage, clear, hasFilters } = useListParams(
    ['category_id', 'type', 'is_active', 'search'] as const,
  )
  const search = useDebounce(filters.search, 300)

  const query = useQuery({
    queryKey: ['questions', page, perPage, filters.category_id, filters.type, filters.is_active, search],
    queryFn: async () =>
      (
        await api.get<Page<Question>>('/questions', {
          params: {
            page,
            per_page: perPage,
            category_id: filters.category_id || undefined,
            type: filters.type || undefined,
            is_active: filters.is_active || undefined,
            search: search || undefined,
          },
        })
      ).data,
    placeholderData: keepPreviousData,
  })

  const toggle = useMutation({
    mutationFn: (q: Question) => api.put(`/questions/${q.id}/status`),
    onSuccess: (_, q) => {
      queryClient.invalidateQueries({ queryKey: ['questions'] })
      queryClient.invalidateQueries({ queryKey: ['categories'] })
      toast.success(q.is_active ? 'Question deactivated' : 'Question activated')
    },
    onError: (e) => toast.error(errorMessage(e)),
  })

  const columns = useMemo(
    () =>
      helper.columns([
        helper.accessor('text', {
          header: 'Question',
          meta: { mobile: 'title', className: 'w-full max-w-0' },
          cell: (info) => (
            <div className="flex min-w-0 items-center gap-1.5">
              <span className="truncate" title={info.getValue()}>
                {info.getValue()}
              </span>
              {info.row.original.image_path && (
                <span title="Has an image">
                  <ImageIcon className="size-3.5 shrink-0 text-muted-foreground" />
                </span>
              )}
            </div>
          ),
        }),
        helper.accessor((q) => q.category?.name ?? '—', {
          id: 'category',
          header: 'Category',
          meta: { mobile: 'subtitle' },
          cell: (info) => <span className="whitespace-nowrap">{info.getValue()}</span>,
        }),
        helper.accessor('type', { header: 'Type', cell: (info) => <StatusBadge status={info.getValue()} /> }),
        helper.accessor('marks', {
          header: 'Marks',
          meta: { align: 'right' },
          cell: (info) => <span className="tabular-nums">{formatMarks(info.getValue())}</span>,
        }),
        helper.accessor((q) => (q.type === 'mcq' && q.attempts_count ? (q.correct_count ?? 0) / q.attempts_count : null), {
          id: 'correct_rate',
          header: 'Answered correctly',
          meta: { align: 'right' },
          cell: (info) => {
            const q = info.row.original
            const rate = info.getValue()
            if (q.type !== 'mcq') return <span className="text-muted-foreground">—</span>
            if (rate === null) return <span className="text-xs text-muted-foreground">Not used yet</span>
            const pct = Math.round(rate * 100)
            // Very easy / very hard questions are worth a review.
            const note = q.attempts_count! >= 5 && (pct >= 90 ? 'very easy' : pct <= 20 ? 'very hard' : null)
            return (
              <span className="tabular-nums" title={`${q.correct_count} of ${q.attempts_count} graded answers correct`}>
                {pct}% <span className="text-xs text-muted-foreground">of {q.attempts_count}</span>
                {note && <span className="ml-1 text-[0.65rem] font-medium text-amber-700 dark:text-amber-400">{note}</span>}
              </span>
            )
          },
        }),
        helper.accessor('is_active', {
          header: 'Active',
          cell: (info) => (
            <span onClick={(e) => e.stopPropagation()}>
              <Switch
                size="sm"
                checked={info.getValue()}
                disabled={toggle.isPending || !can('manage')}
                onCheckedChange={() => toggle.mutate(info.row.original)}
                aria-label={info.getValue() ? 'Deactivate question' : 'Activate question'}
              />
            </span>
          ),
        }),
      ]),
    [toggle, can],
  )

  const rows = useMemo(() => query.data?.data ?? [], [query.data])
  const table = useServerTable({
    columns,
    data: rows,
    total: query.data?.meta.total ?? 0,
    page,
    perPage,
    onPageChange: setPage,
    getRowId: (q) => String(q.id),
  })

  return (
    <>
      <PageHeader
        title="Questions"
        description="The question bank. Tests draw active questions at random; edits never change tests already issued."
      >
        <Can perm="manage">
        <Button size="sm" variant="outline" nativeButton={false} render={<Link to="/admin/questions/bulk-upload" />}>
          <UploadSimpleIcon /> Bulk upload
        </Button>
        <Button size="sm" nativeButton={false} render={<Link to="/admin/questions/new" />}>
          <PlusIcon /> Add question
        </Button>
        </Can>
      </PageHeader>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:w-72">
          <MagnifyingGlassIcon className="absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            className="pl-7"
            placeholder="Search question text"
            aria-label="Search questions"
            value={filters.search}
            onChange={(e) => setFilter('search', e.target.value)}
          />
        </div>
        <NativeSelect aria-label="Category" value={filters.category_id} onChange={(e) => setFilter('category_id', e.target.value)}>
          <NativeSelectOption value="">All categories</NativeSelectOption>
          {(categories.data ?? []).map((c) => (
            <NativeSelectOption key={c.id} value={String(c.id)}>
              {c.name}
            </NativeSelectOption>
          ))}
        </NativeSelect>
        <NativeSelect aria-label="Type" value={filters.type} onChange={(e) => setFilter('type', e.target.value)}>
          <NativeSelectOption value="">All types</NativeSelectOption>
          <NativeSelectOption value="mcq">MCQ</NativeSelectOption>
          <NativeSelectOption value="descriptive">Descriptive</NativeSelectOption>
        </NativeSelect>
        <NativeSelect aria-label="Status" value={filters.is_active} onChange={(e) => setFilter('is_active', e.target.value)}>
          <NativeSelectOption value="">Active and inactive</NativeSelectOption>
          <NativeSelectOption value="1">Active only</NativeSelectOption>
          <NativeSelectOption value="0">Inactive only</NativeSelectOption>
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
          onRowClick={(q) => navigate(`/admin/questions/${q.id}/edit`)}
          emptyMessage={hasFilters ? 'No question matches the filters.' : 'No questions yet — add one or use “Bulk upload”.'}
        />
      )}
    </>
  )
}
