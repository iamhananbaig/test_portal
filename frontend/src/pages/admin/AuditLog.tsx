import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { MagnifyingGlassIcon } from '@phosphor-icons/react'

import { PageHeader } from '@/components/app/app-layout'
import { AuditTimeline, type AuditEntry } from '@/components/app/audit'
import { EmptyState, ErrorAlert, Loading } from '@/components/app/shared'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { useDebounce } from '@/hooks/useDebounce'
import { useListParams } from '@/hooks/use-list-params'
import api from '@/services/api'

interface AuditPage {
  data: AuditEntry[]
  meta: { total: number; last_page: number; current_page: number }
  subject_types: string[]
}

export default function AuditLog() {
  const { filters, page, setFilter, setPage, clear, hasFilters } = useListParams(['search', 'subject_type', 'from', 'to'] as const, 50)
  const search = useDebounce(filters.search, 300)

  const query = useQuery({
    queryKey: ['audit-log', page, search, filters.subject_type, filters.from, filters.to],
    queryFn: async () =>
      (
        await api.get<AuditPage>('/audit-log', {
          params: { page, search: search || undefined, subject_type: filters.subject_type || undefined, from: filters.from || undefined, to: filters.to || undefined },
        })
      ).data,
    placeholderData: keepPreviousData,
  })

  const meta = query.data?.meta

  return (
    <>
      <PageHeader
        title="Audit log"
        description="Every change made on the admin side — who, when, and what changed (old → new). Candidates answering tests aren't listed."
      />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:w-72">
          <MagnifyingGlassIcon className="absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input className="pl-7" placeholder="Search summary, record or user" aria-label="Search the audit log" value={filters.search} onChange={(e) => setFilter('search', e.target.value)} />
        </div>
        <NativeSelect aria-label="Record type" value={filters.subject_type} onChange={(e) => setFilter('subject_type', e.target.value)}>
          <NativeSelectOption value="">All records</NativeSelectOption>
          {query.data?.subject_types.map((t) => (
            <NativeSelectOption key={t} value={t}>
              {t}
            </NativeSelectOption>
          ))}
        </NativeSelect>
        <Input type="date" aria-label="From" className="w-auto" value={filters.from} onChange={(e) => setFilter('from', e.target.value)} />
        <span className="text-xs text-muted-foreground">to</span>
        <Input type="date" aria-label="To" className="w-auto" value={filters.to} onChange={(e) => setFilter('to', e.target.value)} />
        {hasFilters && (
          <Button variant="ghost" size="sm" onClick={clear}>
            Clear filters
          </Button>
        )}
      </div>
      <ErrorAlert error={query.error} />
      {query.isPending ? (
        <Loading />
      ) : !query.data?.data.length ? (
        <EmptyState title="Nothing recorded" description={hasFilters ? 'No entry matches the filters.' : 'Changes appear here as people use the admin side.'} />
      ) : (
        <>
          <AuditTimeline entries={query.data.data} />
          {meta && meta.last_page > 1 && (
            <div className="mt-3 flex items-center justify-between text-xs text-muted-foreground">
              <span>{meta.total.toLocaleString()} entries</span>
              <div className="flex items-center gap-2">
                <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>
                  Newer
                </Button>
                <span className="tabular-nums">
                  {page} / {meta.last_page}
                </span>
                <Button size="sm" variant="outline" disabled={page >= meta.last_page} onClick={() => setPage(page + 1)}>
                  Older
                </Button>
              </div>
            </div>
          )}
        </>
      )}
    </>
  )
}
