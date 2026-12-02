import { useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query'
import { useTable } from '@tanstack/react-table'
import { DownloadSimpleIcon, MagnifyingGlassIcon, WarningIcon } from '@phosphor-icons/react'

import { PageHeader } from '@/components/app/app-layout'
import { DataTable } from '@/components/app/data-table'
import { columnHelper, features } from '@/components/app/data-table-columns'
import { EmptyState, ErrorAlert, Loading, Stat, StatusBadge } from '@/components/app/shared'
import { TestIdLink } from '@/components/app/test-id-link'
import { DepartmentChart, type DepartmentRow } from '@/components/app/department-chart'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Spinner } from '@/components/ui/spinner'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useDebounce } from '@/hooks/useDebounce'
import { usePeopleMeta } from '@/hooks/use-people-meta'
import { errorMessage } from '@/lib/errors'
import { toast } from '@/lib/toast'
import { EMPLOYMENT_STATUSES } from '@/lib/types'
import { cn, formatDate, formatMarks } from '@/lib/utils'
import api from '@/services/api'

interface PersonRow {
  candidate_id: number
  name: string
  employee_id: string
  department: string | null
  designation: string | null
  employment_status: string
  excel_score: number | null
  tests_count: number
  passed_count: number
  failed_count: number
  average_percent: number | null
  best_percent: number | null
  latest_percent: number | null
  latest_at: string | null
  categories: Record<string, number | null>
}

interface TestRow {
  id: number
  test_id: string
  candidate_id: number
  name: string
  employee_id: string
  department: string | null
  submitted_at: string
  total_marks: number
  obtained_marks: number
  percent: number | null
  passed: boolean | null
  categories: Record<string, number | null>
}

interface Report {
  range: { from: string; to: string }
  summary: { people: number; tests: number; pending_review: number; average_percent: number | null; pass_rate: number | null }
  departments: DepartmentRow[]
  categories: string[]
  people: PersonRow[]
  tests: TestRow[]
}

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

/** Quick ranges, computed from today. */
function presets(): { key: string; label: string; from: string; to: string }[] {
  const now = new Date()
  const y = now.getFullYear()
  const m = now.getMonth()
  const q = Math.floor(m / 3) * 3
  return [
    { key: 'this-month', label: 'This month', from: iso(new Date(y, m, 1)), to: iso(new Date(y, m + 1, 0)) },
    { key: 'last-month', label: 'Last month', from: iso(new Date(y, m - 1, 1)), to: iso(new Date(y, m, 0)) },
    { key: 'this-quarter', label: 'This quarter', from: iso(new Date(y, q, 1)), to: iso(new Date(y, q + 3, 0)) },
    { key: 'last-quarter', label: 'Last quarter', from: iso(new Date(y, q - 3, 1)), to: iso(new Date(y, q, 0)) },
    // "This year" before "Last 12 months": in December they're the same range and should read as the year.
    { key: 'this-year', label: 'This year', from: `${y}-01-01`, to: `${y}-12-31` },
    { key: 'last-12', label: 'Last 12 months', from: iso(new Date(y, m - 11, 1)), to: iso(new Date(y, m + 1, 0)) },
    { key: 'last-year', label: 'Last year', from: `${y - 1}-01-01`, to: `${y - 1}-12-31` },
  ]
}

/** Percentage coloured by band (green ≥ 70, amber ≥ 50, red below). */
function Pct({ value, strong }: { value: number | null | undefined; strong?: boolean }) {
  if (value === null || value === undefined) return <span className="text-muted-foreground">—</span>
  return (
    <span
      className={cn(
        'tabular-nums',
        strong && 'font-semibold',
        value >= 70 ? 'text-emerald-700 dark:text-emerald-400' : value >= 50 ? 'text-amber-700 dark:text-amber-400' : 'text-destructive',
      )}
    >
      {formatMarks(value)}%
    </span>
  )
}

const personHelper = columnHelper<PersonRow>()
const testHelper = columnHelper<TestRow>()

export default function Reports() {
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const meta = usePeopleMeta()
  const [view, setView] = useState<'people' | 'tests'>('people')
  const ranges = useMemo(() => presets(), [])
  const fallback = ranges.find((r) => r.key === 'this-year')!

  const from = params.get('from') || fallback.from
  const to = params.get('to') || fallback.to
  const department = params.get('department') ?? ''
  const designation = params.get('designation') ?? ''
  const status = params.get('employment_status') ?? ''
  const searchInput = params.get('search') ?? ''
  const search = useDebounce(searchInput, 300)

  const set = (patch: Record<string, string>) =>
    setParams(
      (prev) => {
        Object.entries(patch).forEach(([k, v]) => (v ? prev.set(k, v) : prev.delete(k)))
        return prev
      },
      { replace: true },
    )

  const filters = {
    from,
    to,
    department: department || undefined,
    designation: designation || undefined,
    employment_status: status || undefined,
    search: search || undefined,
  }
  const validRange = from <= to

  const query = useQuery({
    queryKey: ['report', filters],
    enabled: validRange,
    queryFn: async () => (await api.get<Report>('/reports/performance', { params: filters })).data,
    placeholderData: keepPreviousData,
  })

  const exportFile = useMutation({
    mutationFn: async () => {
      const response = await api.get<Blob>('/reports/performance/export', { params: filters, responseType: 'blob' })
      const url = URL.createObjectURL(response.data)
      const link = document.createElement('a')
      link.href = url
      link.download = `appraisal-scores-${from}-to-${to}.xlsx`
      link.click()
      URL.revokeObjectURL(url)
    },
    onError: (e) => toast.error(errorMessage(e)),
  })

  const categories = useMemo(() => query.data?.categories ?? [], [query.data])

  const personColumns = useMemo(
    () =>
      personHelper.columns([
        personHelper.accessor('employee_id', {
          header: 'Employee ID',
          meta: { mobile: 'subtitle' },
          cell: (info) => <span className="font-mono text-xs">{info.getValue()}</span>,
        }),
        personHelper.accessor('name', {
          header: 'Name',
          meta: { mobile: 'title' },
          cell: (info) => (
            <div className="min-w-0">
              <div className="truncate font-medium">{info.getValue()}</div>
              <div className="truncate text-xs text-muted-foreground">
                {[info.row.original.designation, info.row.original.department].filter(Boolean).join(' · ') || '—'}
              </div>
            </div>
          ),
        }),
        personHelper.accessor('employment_status', { header: 'Status', cell: (info) => <StatusBadge status={info.getValue()} /> }),
        personHelper.accessor('tests_count', {
          header: 'Tests',
          meta: { align: 'right' },
          cell: (info) => <span className="tabular-nums">{info.getValue()}</span>,
        }),
        personHelper.accessor('average_percent', {
          header: 'Average',
          meta: { align: 'right' },
          sortUndefined: 'last',
          cell: (info) => <Pct value={info.getValue()} strong />,
        }),
        personHelper.accessor((r) => r.passed_count + r.failed_count, {
          id: 'pass_fail',
          header: 'Passed',
          meta: { align: 'right' },
          cell: (info) =>
            info.getValue() ? (
              <span className="tabular-nums">
                {info.row.original.passed_count}/{info.getValue()}
              </span>
            ) : (
              <span className="text-muted-foreground">—</span>
            ),
        }),
        personHelper.accessor('best_percent', { header: 'Best', meta: { align: 'right' }, cell: (info) => <Pct value={info.getValue()} /> }),
        personHelper.accessor('latest_percent', {
          header: 'Latest',
          meta: { align: 'right' },
          cell: (info) => (
            <span title={formatDate(info.row.original.latest_at)}>
              <Pct value={info.getValue()} />
            </span>
          ),
        }),
        ...categories.map((c) =>
          personHelper.accessor((row) => row.categories[c] ?? null, {
            id: `cat:${c}`,
            header: c,
            meta: { align: 'right' as const },
            cell: (info) => <Pct value={info.getValue()} />,
          }),
        ),
        personHelper.accessor('excel_score', {
          header: 'Excel /20',
          meta: { align: 'right' },
          cell: (info) =>
            info.getValue() !== null ? (
              <span className="text-muted-foreground tabular-nums" title="Shown for reference — not included in the average">
                {formatMarks(info.getValue())}
              </span>
            ) : (
              <span className="text-muted-foreground">—</span>
            ),
        }),
      ]),
    [categories],
  )

  const testColumns = useMemo(
    () =>
      testHelper.columns([
        testHelper.accessor('employee_id', { header: 'Employee ID', cell: (info) => <span className="font-mono text-xs">{info.getValue()}</span> }),
        testHelper.accessor('name', { header: 'Name', meta: { mobile: 'title' }, cell: (info) => <span className="font-medium">{info.getValue()}</span> }),
        testHelper.accessor('test_id', {
          header: 'Test',
          cell: (info) => <TestIdLink id={info.row.original.id} testId={info.getValue()} />,
        }),
        testHelper.accessor('submitted_at', { header: 'Date', meta: { mobile: 'subtitle' }, cell: (info) => formatDate(info.getValue()) }),
        testHelper.accessor('obtained_marks', {
          header: 'Marks',
          meta: { align: 'right' },
          cell: (info) => (
            <span className="tabular-nums">
              {formatMarks(info.getValue())} / {formatMarks(info.row.original.total_marks)}
            </span>
          ),
        }),
        testHelper.accessor('percent', { header: '%', meta: { align: 'right' }, cell: (info) => <Pct value={info.getValue()} strong /> }),
        testHelper.accessor('passed', {
          header: 'Result',
          cell: (info) =>
            info.getValue() === null ? (
              <span className="text-muted-foreground">—</span>
            ) : (
              <span className={cn('text-xs font-semibold', info.getValue() ? 'text-emerald-700 dark:text-emerald-400' : 'text-destructive')}>
                {info.getValue() ? 'Pass' : 'Fail'}
              </span>
            ),
        }),
        ...categories.map((c) =>
          testHelper.accessor((row) => row.categories[c] ?? null, {
            id: `cat:${c}`,
            header: c,
            meta: { align: 'right' as const },
            cell: (info) => <Pct value={info.getValue()} />,
          }),
        ),
      ]),
    [categories],
  )

  const peopleTable = useTable({
    features,
    columns: personColumns,
    data: query.data?.people ?? [],
    getRowId: (r) => String(r.candidate_id),
    initialState: { pagination: { pageIndex: 0, pageSize: 50 } },
  })
  const testsTable = useTable({
    features,
    columns: testColumns,
    data: query.data?.tests ?? [],
    getRowId: (r) => String(r.id),
    initialState: { pagination: { pageIndex: 0, pageSize: 50 }, sorting: [{ id: 'submitted_at', desc: true }] },
  })

  const activePreset = ranges.find((r) => r.from === from && r.to === to)?.key ?? 'custom'
  const s = query.data?.summary

  return (
    <>
      <PageHeader
        title="Reports"
        description="Test scores of employees (people with an employee ID) for a period — for appraisals. The Excel practical score is shown for reference and never included in averages."
      >
        <Button size="sm" variant="outline" disabled={!query.data?.people.length || exportFile.isPending} onClick={() => exportFile.mutate()}>
          {exportFile.isPending ? <Spinner /> : <DownloadSimpleIcon />} Export to Excel
        </Button>
      </PageHeader>

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <NativeSelect
          aria-label="Period"
          value={activePreset}
          onChange={(e) => {
            const r = ranges.find((x) => x.key === e.target.value)
            if (r) set({ from: r.from, to: r.to })
          }}
        >
          {ranges.map((r) => (
            <NativeSelectOption key={r.key} value={r.key}>
              {r.label}
            </NativeSelectOption>
          ))}
          <NativeSelectOption value="custom" disabled>
            Custom range
          </NativeSelectOption>
        </NativeSelect>
        <Input type="date" aria-label="From" className="w-auto" value={from} max={to} onChange={(e) => set({ from: e.target.value })} />
        <span className="text-xs text-muted-foreground">to</span>
        <Input type="date" aria-label="To" className="w-auto" value={to} min={from} onChange={(e) => set({ to: e.target.value })} />
      </div>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:w-64">
          <MagnifyingGlassIcon className="absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input className="pl-7" placeholder="Name, employee ID or Test ID" aria-label="Search" value={searchInput} onChange={(e) => set({ search: e.target.value })} />
        </div>
        <NativeSelect aria-label="Department" value={department} onChange={(e) => set({ department: e.target.value })}>
          <NativeSelectOption value="">All departments</NativeSelectOption>
          {meta.data?.departments.map((d) => (
            <NativeSelectOption key={d} value={d}>
              {d}
            </NativeSelectOption>
          ))}
        </NativeSelect>
        <NativeSelect aria-label="Designation" value={designation} onChange={(e) => set({ designation: e.target.value })}>
          <NativeSelectOption value="">All designations</NativeSelectOption>
          {meta.data?.designations.map((d) => (
            <NativeSelectOption key={d} value={d}>
              {d}
            </NativeSelectOption>
          ))}
        </NativeSelect>
        <NativeSelect aria-label="Status" value={status} onChange={(e) => set({ employment_status: e.target.value })}>
          <NativeSelectOption value="">All employees</NativeSelectOption>
          {EMPLOYMENT_STATUSES.filter((x) => x.value !== 'candidate').map((x) => (
            <NativeSelectOption key={x.value} value={x.value}>
              {x.plural}
            </NativeSelectOption>
          ))}
        </NativeSelect>
        {(department || designation || status || searchInput) && (
          <Button variant="ghost" size="sm" onClick={() => set({ department: '', designation: '', employment_status: '', search: '' })}>
            Clear filters
          </Button>
        )}
      </div>

      {!validRange && <ErrorAlert error={new Error('The start date must be on or before the end date.')} />}
      <ErrorAlert error={query.error} />

      {query.isPending ? (
        validRange && <Loading />
      ) : (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Employees" value={s?.people ?? 0} hint={`${formatDate(from)} – ${formatDate(to)}`} />
            <Stat label="Graded tests" value={s?.tests ?? 0} />
            <Stat
              label="Overall average"
              value={<Pct value={s?.average_percent} strong />}
              hint={s?.pass_rate !== null && s?.pass_rate !== undefined ? `Pass rate ${formatMarks(s.pass_rate)}%` : 'Mean of test percentages'}
            />
            <Stat
              label="Waiting for marking"
              value={s?.pending_review ?? 0}
              tone={s?.pending_review ? 'warning' : undefined}
              hint={s?.pending_review ? 'Not included until marked' : undefined}
            />
          </div>

          {s && s.pending_review > 0 && (
            <p className="mb-3 flex items-center gap-1.5 text-xs text-amber-700 dark:text-amber-400">
              <WarningIcon className="size-3.5" /> {s.pending_review} test{s.pending_review === 1 ? '' : 's'} in this period still need descriptive marking and are left out.
            </p>
          )}

          {query.data && query.data.people.length === 0 ? (
            <EmptyState
              title="No graded tests for employees in this period"
              description="Only people with an employee ID are included. Give someone an employee ID (or link their tests) and they'll appear here."
            />
          ) : (
            <>
              {query.data && query.data.departments.length > 1 && !department && (
                <div className="mb-4">
                  <DepartmentChart rows={query.data.departments} />
                </div>
              )}
              <Tabs value={view} onValueChange={(v) => setView(v as 'people' | 'tests')} className="mb-3">
                <TabsList>
                  <TabsTrigger value="people">Summary by employee {query.data?.people.length}</TabsTrigger>
                  <TabsTrigger value="tests">Test-wise scores {query.data?.tests.length}</TabsTrigger>
                </TabsList>
              </Tabs>
              {view === 'people' ? (
                <DataTable table={peopleTable} sticky onRowClick={(r) => navigate(`/admin/candidates/${r.candidate_id}`)} />
              ) : (
                <DataTable table={testsTable} sticky onRowClick={(r) => navigate(`/admin/tests/${r.id}`)} />
              )}
            </>
          )}
        </>
      )}
    </>
  )
}
