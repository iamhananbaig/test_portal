import { useMemo } from 'react'
import { Link, useNavigate } from 'react-router'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ImageIcon, MagnifyingGlassIcon, PlusIcon, UploadSimpleIcon } from '@phosphor-icons/react'

import { PageHeader } from '@/components/app/app-layout'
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

interface Question {
  id: number
  category_id: number
  category: Category | null
  type: 'mcq' | 'descriptive'
  text: string
  image_path: string | null
  marks: number
  is_active: boolean
}

const helper = columnHelper<Question>()

export default function QuestionBank() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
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
        helper.accessor('is_active', {
          header: 'Active',
          cell: (info) => (
            <span onClick={(e) => e.stopPropagation()}>
              <Switch
                size="sm"
                checked={info.getValue()}
                disabled={toggle.isPending}
                onCheckedChange={() => toggle.mutate(info.row.original)}
                aria-label={info.getValue() ? 'Deactivate question' : 'Activate question'}
              />
            </span>
          ),
        }),
      ]),
    [toggle],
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
        <Button size="sm" variant="outline" nativeButton={false} render={<Link to="/admin/questions/bulk-upload" />}>
          <UploadSimpleIcon /> Bulk upload
        </Button>
        <Button size="sm" nativeButton={false} render={<Link to="/admin/questions/new" />}>
          <PlusIcon /> Add question
        </Button>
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
