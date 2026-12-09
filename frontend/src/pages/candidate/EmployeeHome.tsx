import { useEffect, useState, type ReactNode } from 'react'
import { Navigate, useNavigate } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import axios from 'axios'
import { ArrowClockwiseIcon, ArrowRightIcon, ClockIcon, LockSimpleIcon, SignOutIcon } from '@phosphor-icons/react'

import { BrandMark } from '@/components/app/brand'
import { CandidateShell } from '@/components/app/candidate-shell'
import { ErrorAlert, Loading } from '@/components/app/shared'
import { tones } from '@/components/app/tones'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { clearEmployeeSession, getEmployeeSession } from '@/lib/employee-session'
import { cn, formatDate, formatDateTime, formatMarks } from '@/lib/utils'
import { candidateApi } from '@/services/api'

interface CurrentTest {
  test_id: string
  title: string | null
  status: 'ready' | 'in_progress'
  duration_minutes: number
  question_count: number
  available_from: string | null
  start_by: string | null
  is_open: boolean
}

interface PastTest {
  test_id: string
  title: string | null
  outcome: 'graded' | 'marking' | 'missed'
  date: string | null
  question_count: number
  total_marks: number
  obtained: number | null
  percent: number | null
  passed: boolean | null
}

interface EmployeeData {
  name: string
  employee_id: string
  tests: CurrentTest[]
  history: PastTest[]
}

/** "My tests" for an employee signed in with employee ID + CNIC: tests to take, then past results. */
export default function EmployeeHome() {
  const navigate = useNavigate()
  const [session] = useState(getEmployeeSession)

  const query = useQuery({
    queryKey: ['employee-tests', session?.employee_id],
    enabled: session !== null,
    retry: false,
    refetchOnWindowFocus: true,
    queryFn: async () => (await candidateApi.post<EmployeeData>('/candidate/employee-tests', session)).data,
  })

  // The ID/CNIC no longer match (changed by HR, or the person left): sign out and start over.
  const stale = axios.isAxiosError(query.error) && query.error.response?.status === 404
  useEffect(() => {
    if (stale) clearEmployeeSession()
  }, [stale])

  if (!session || stale) return <Navigate to="/candidate?mode=employee" replace />

  const signOut = () => {
    clearEmployeeSession()
    navigate('/candidate?mode=employee', { replace: true })
  }

  const data = query.data
  const open = (t: CurrentTest) => navigate(t.status === 'in_progress' ? `/candidate/${t.test_id}/test` : `/candidate/${t.test_id}/instructions`)

  return (
    <CandidateShell className="max-w-xl">
      <div className="rounded-xl border bg-card p-6 shadow-sm">
        <div className="flex items-start justify-between gap-3">
          <BrandMark subtitle="Online assessment" />
          <Button variant="ghost" size="sm" onClick={signOut}>
            <SignOutIcon /> Sign out
          </Button>
        </div>

        {query.isPending ? (
          <Loading />
        ) : !data ? (
          <ErrorAlert error={query.error} />
        ) : (
          <div className="grid gap-6">
            <div>
              <p className="text-sm text-muted-foreground">Welcome,</p>
              <h1 className="text-lg font-semibold">{data.name}</h1>
              <p className="font-mono text-xs text-muted-foreground">{data.employee_id}</p>
            </div>

            <section className="grid gap-2">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold">Tests to take</h2>
                <Button variant="ghost" size="xs" disabled={query.isFetching} onClick={() => query.refetch()}>
                  {query.isFetching ? <Spinner /> : <ArrowClockwiseIcon />} Refresh
                </Button>
              </div>
              {data.tests.length === 0 ? (
                <p className="rounded-lg border border-dashed p-4 text-center text-sm text-muted-foreground">
                  No tests are waiting for you. HR will let you know when one is issued.
                </p>
              ) : (
                <ul className="grid gap-2">
                  {data.tests.map((t) => (
                    <CurrentTestRow key={t.test_id} test={t} onOpen={() => open(t)} />
                  ))}
                </ul>
              )}
            </section>

            <section className="grid gap-2">
              <h2 className="text-sm font-semibold">History</h2>
              {data.history.length === 0 ? (
                <p className="rounded-lg border border-dashed p-4 text-center text-sm text-muted-foreground">No past tests yet.</p>
              ) : (
                <ul className="divide-y rounded-lg border">
                  {data.history.map((t) => (
                    <PastTestRow key={t.test_id} test={t} />
                  ))}
                </ul>
              )}
            </section>
          </div>
        )}
      </div>
    </CandidateShell>
  )
}

function CurrentTestRow({ test: t, onOpen }: { test: CurrentTest; onOpen: () => void }) {
  return (
    <li className="rounded-lg border p-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="truncate font-medium">{t.title ?? 'Online test'}</div>
          <div className="text-xs text-muted-foreground">
            {t.question_count} questions · {t.duration_minutes} min · <span className="font-mono">{t.test_id}</span>
          </div>
        </div>
        {t.is_open ? (
          <Button size="sm" onClick={onOpen}>
            {t.status === 'in_progress' ? 'Continue' : 'Open'} <ArrowRightIcon />
          </Button>
        ) : (
          <Button size="sm" variant="outline" disabled>
            <LockSimpleIcon /> Not open
          </Button>
        )}
      </div>
      <div className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground">
        <ClockIcon className="size-3.5 shrink-0" />
        {t.status === 'in_progress'
          ? 'In progress — the timer is running.'
          : t.is_open
            ? `Start by ${formatDateTime(t.start_by)}`
            : `Opens ${formatDateTime(t.available_from)} · start by ${formatDateTime(t.start_by)}`}
      </div>
    </li>
  )
}

function PastTestRow({ test: t }: { test: PastTest }) {
  return (
    <li className="flex items-center justify-between gap-3 p-3">
      <div className="min-w-0">
        <div className="truncate text-sm font-medium">{t.title ?? 'Online test'}</div>
        <div className="text-xs text-muted-foreground">
          {formatDate(t.date)} · <span className="font-mono">{t.test_id}</span>
        </div>
      </div>
      <div className="shrink-0 text-right">
        {t.outcome === 'graded' ? (
          <>
            <div className="text-sm font-semibold tabular-nums">
              {formatMarks(t.obtained)} / {formatMarks(t.total_marks)}
              {t.percent !== null && <span className="ml-1 font-normal text-muted-foreground">({t.percent}%)</span>}
            </div>
            {t.passed !== null && <Pill className={t.passed ? tones.green : tones.red}>{t.passed ? 'Passed' : 'Not passed'}</Pill>}
          </>
        ) : t.outcome === 'marking' ? (
          <Pill className={tones.amber}>Being marked</Pill>
        ) : (
          <Pill className={tones.muted}>Missed</Pill>
        )}
      </div>
    </li>
  )
}

function Pill({ className, children }: { className: string; children: ReactNode }) {
  return <span className={cn('inline-flex h-5 items-center rounded px-1.5 text-[0.7rem] font-semibold', className)}>{children}</span>
}
