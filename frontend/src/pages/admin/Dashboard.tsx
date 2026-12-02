import { Link } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import { ArrowRightIcon, PencilLineIcon, PlusIcon } from '@phosphor-icons/react'

import { PageHeader } from '@/components/app/app-layout'
import { Can } from '@/components/app/can'
import { Score } from '@/components/app/score'
import { EmptyState, ErrorAlert, Loading, Stat, StatusBadge } from '@/components/app/shared'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import type { Page } from '@/lib/types'
import { formatDateTime } from '@/lib/utils'
import api from '@/services/api'

interface DashboardStats {
  total_questions: number
  active_questions: number
  total_categories: number
  total_tests: number
  pending_marking: number
  tests_by_status: Record<'ready' | 'in_progress' | 'pending_review' | 'completed' | 'expired', number>
}

interface RecentResult {
  id: number
  candidate_name: string
  test_id: string
  total_marks: number
  total_obtained: number | null
  is_finalized: boolean
  status: string
  submitted_at: string | null
}

const STATUS_ORDER = ['ready', 'in_progress', 'pending_review', 'completed', 'expired'] as const

export default function Dashboard() {
  const stats = useQuery({
    queryKey: ['dashboard-stats'],
    queryFn: async () => (await api.get<DashboardStats>('/dashboard/stats')).data,
  })

  const recent = useQuery({
    queryKey: ['results', 'recent'],
    queryFn: async () => (await api.get<Page<RecentResult>>('/results', { params: { per_page: 5 } })).data.data,
  })

  if (stats.isPending) return <Loading />
  if (!stats.data) return <ErrorAlert error={stats.error ?? new Error('Could not load the dashboard.')} />

  const s = stats.data

  return (
    <>
      <PageHeader title="Dashboard" description="Where things stand across tests, marking and the question bank.">
        <Can perm="manage">
        <Button size="sm" nativeButton={false} render={<Link to="/admin/tests/new" />}>
          <PlusIcon /> Create test
        </Button>
        </Can>
      </PageHeader>

      {s.pending_marking > 0 && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-md border border-violet-500/30 bg-violet-500/10 px-3 py-2 text-sm">
          <span className="flex items-center gap-2">
            <PencilLineIcon className="size-4 text-violet-700 dark:text-violet-400" />
            <span>
              <span className="font-medium">{s.pending_marking}</span>{' '}
              {s.pending_marking === 1 ? 'test is' : 'tests are'} waiting for descriptive marking.
            </span>
          </span>
          <Button size="sm" variant="outline" nativeButton={false} render={<Link to="/admin/marking" />}>
            Start marking <ArrowRightIcon data-icon="inline-end" />
          </Button>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Tests issued" value={s.total_tests} />
        <Stat label="Pending marking" value={s.pending_marking} tone={s.pending_marking > 0 ? 'warning' : undefined} />
        <Stat label="Active questions" value={s.active_questions} hint={`${s.total_questions} in the bank`} />
        <Stat label="Categories" value={s.total_categories} />
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-5">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Tests by status</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="divide-y">
              {STATUS_ORDER.map((status) => (
                <li key={status}>
                  <Link
                    to={`/admin/tests?status=${status}`}
                    className="flex items-center justify-between gap-2 py-2 text-sm hover:text-primary"
                  >
                    <StatusBadge status={status} />
                    <span className="font-medium tabular-nums">{s.tests_by_status[status] ?? 0}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>

        <Card className="lg:col-span-3">
          <CardHeader>
            <CardTitle>Latest results</CardTitle>
            <CardAction>
              <Button size="sm" variant="ghost" nativeButton={false} render={<Link to="/admin/results" />}>
                All results <ArrowRightIcon data-icon="inline-end" />
              </Button>
            </CardAction>
          </CardHeader>
          <CardContent>
            {recent.isPending ? (
              <Loading />
            ) : !recent.data?.length ? (
              <EmptyState title="No results yet" description="Results appear here as candidates submit their tests." />
            ) : (
              <ul className="divide-y">
                {recent.data.map((r) => (
                  <li key={r.id}>
                    <Link
                      to={`/admin/results/${r.id}`}
                      className="flex items-center justify-between gap-3 py-2 text-sm hover:bg-muted/40"
                    >
                      <span className="min-w-0">
                        <span className="block truncate font-medium">{r.candidate_name}</span>
                        <span className="block text-xs text-muted-foreground">
                          {r.test_id} · {formatDateTime(r.submitted_at)}
                        </span>
                      </span>
                      <Score obtained={r.total_obtained} total={r.total_marks} provisional={!r.is_finalized} />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </>
  )
}
