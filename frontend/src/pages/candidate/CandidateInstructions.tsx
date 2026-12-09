import { useEffect, useState } from 'react'
import { Link, Navigate, useNavigate, useParams } from 'react-router'
import { useMutation, useQuery } from '@tanstack/react-query'
import { ArrowLeftIcon, ClockIcon, LockSimpleIcon, ListNumbersIcon, PlayIcon, TrophyIcon } from '@phosphor-icons/react'

import { CandidateShell } from '@/components/app/candidate-shell'
import { ErrorAlert, Loading } from '@/components/app/shared'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Spinner } from '@/components/ui/spinner'
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { candidateHome } from '@/lib/employee-session'
import { formatDateTime, formatMarks } from '@/lib/utils'
import { candidateApi } from '@/services/api'

interface InstructionsData {
  test_id: string
  title: string | null
  candidate_name: string
  duration_minutes: number
  total_marks: number
  status: string
  require_fullscreen?: boolean
  available_from: string | null
  start_by: string | null
  category_breakdown: { category: string; count: number; marks: number }[]
}

const RULES = [
  'The timer starts as soon as you press “Start test” and keeps running if you close the page.',
  'Move between questions with Previous / Next or the question list. You can change answers until you submit.',
  'Answers save automatically — watch for “Saved” at the top.',
  'Flag a question to come back to it later.',
  'When time runs out, your test is submitted automatically with the answers saved so far.',
  'Stay on the test page. Switching to other tabs or windows, copying and pasting are recorded and shown to the hiring team.',
  'Use a laptop or desktop, and keep a steady internet connection.',
]

export default function CandidateInstructions() {
  const { testId } = useParams<{ testId: string }>()
  const navigate = useNavigate()
  const [agreed, setAgreed] = useState(false)

  const query = useQuery({
    queryKey: ['candidate-instructions', testId],
    queryFn: async () => (await candidateApi.get<InstructionsData>(`/candidate/${testId}/instructions`)).data,
    retry: false,
  })

  // Scheduled tests: "Start" unlocks by itself when the window opens.
  const opensAt = query.data?.available_from ? new Date(query.data.available_from).getTime() : 0
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (opensAt <= now) return
    const timer = window.setTimeout(() => setNow(Date.now()), Math.min(opensAt - now + 500, 2 ** 31 - 1))
    return () => window.clearTimeout(timer)
  }, [opensAt, now])
  const notOpen = opensAt > now

  const start = useMutation({
    mutationFn: () => candidateApi.post(`/candidate/${testId}/start`),
    onSuccess: () => {
      // Full-screen tests: enter it from this click (browsers only allow it from a user action).
      if (query.data?.require_fullscreen) document.documentElement.requestFullscreen?.().catch(() => {})
      navigate(`/candidate/${testId}/test`)
    },
  })

  if (query.isPending) {
    return (
      <CandidateShell>
        <Loading />
      </CandidateShell>
    )
  }

  const data = query.data
  // Already started or finished: go to the right screen instead of offering "Start".
  if (data?.status === 'in_progress') return <Navigate to={`/candidate/${testId}/test`} replace />
  if (data && ['pending_review', 'completed'].includes(data.status)) return <Navigate to={`/candidate/${testId}/complete`} replace />

  if (!data || data.status !== 'ready') {
    return (
      <CandidateShell>
        <ErrorAlert error={query.error ?? new Error(data?.status === 'expired' ? 'This test has expired. Ask the hiring team for a new one.' : 'This test cannot be started.')} />
        <Button variant="outline" nativeButton={false} render={<Link to={candidateHome()} />}>
          <ArrowLeftIcon /> Back to sign-in
        </Button>
      </CandidateShell>
    )
  }

  const questionCount = data.category_breakdown.reduce((s, c) => s + c.count, 0)

  return (
    <CandidateShell className="max-w-2xl">
      <div className="rounded-xl border bg-card shadow-sm">
        <div className="border-b p-5">
          <p className="text-sm text-muted-foreground">Welcome,</p>
          <h1 className="text-lg font-semibold">{data.candidate_name}</h1>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {data.title && <span className="font-medium text-foreground">{data.title} · </span>}
            <span className="font-mono">{data.test_id}</span>
            {data.start_by && <span> · start by {formatDateTime(data.start_by)}</span>}
          </p>
          <div className="mt-4 grid grid-cols-3 gap-2 text-center">
            <Fact icon={<ClockIcon />} label="Time" value={`${data.duration_minutes} min`} />
            <Fact icon={<ListNumbersIcon />} label="Questions" value={String(questionCount)} />
            <Fact icon={<TrophyIcon />} label="Marks" value={formatMarks(data.total_marks)} />
          </div>
        </div>

        <div className="grid gap-5 p-5">
          <section>
            <h2 className="mb-2 text-sm font-semibold">What's in the test</h2>
            <div className="overflow-hidden rounded-lg border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Section</TableHead>
                    <TableHead className="text-right">Questions</TableHead>
                    <TableHead className="text-right">Marks</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.category_breakdown.map((c) => (
                    <TableRow key={c.category}>
                      <TableCell>{c.category}</TableCell>
                      <TableCell className="text-right tabular-nums">{c.count}</TableCell>
                      <TableCell className="text-right tabular-nums">{formatMarks(c.marks)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
                <TableFooter>
                  <TableRow>
                    <TableCell>Total</TableCell>
                    <TableCell className="text-right tabular-nums">{questionCount}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatMarks(data.total_marks)}</TableCell>
                  </TableRow>
                </TableFooter>
              </Table>
            </div>
          </section>

          {data.require_fullscreen && (
            <p className="rounded-md border border-primary/30 bg-primary/5 p-3 text-sm">
              <span className="font-medium">This test runs in full screen.</span> It switches to full screen when you start; leaving full screen hides the questions until
              you return, and is recorded.
            </p>
          )}

          <section>
            <h2 className="mb-2 text-sm font-semibold">Before you start</h2>
            <ol className="list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
              {RULES.map((rule) => (
                <li key={rule}>{rule}</li>
              ))}
            </ol>
          </section>

          {notOpen && (
            <p className="flex items-center gap-2 rounded-md border bg-muted/40 p-3 text-sm">
              <LockSimpleIcon className="size-4 shrink-0 text-muted-foreground" />
              <span>
                This test opens <span className="font-medium">{formatDateTime(data.available_from)}</span>. You can start it from then — this page unlocks by itself.
              </span>
            </p>
          )}

          <ErrorAlert error={start.error} />

          <label className="flex items-start gap-2 rounded-md border bg-muted/40 p-3 text-sm">
            <Checkbox className="mt-0.5" checked={agreed} onCheckedChange={(on) => setAgreed(on === true)} />
            <span>
              I've read the instructions and I'm ready. I understand the {data.duration_minutes}-minute timer starts now and can't be paused.
            </span>
          </label>

          <div className="flex flex-wrap justify-between gap-2">
            <Button variant="ghost" nativeButton={false} render={<Link to={candidateHome()} />}>
              <ArrowLeftIcon /> Back
            </Button>
            <Button size="lg" disabled={!agreed || notOpen || start.isPending} onClick={() => start.mutate()}>
              {start.isPending ? <Spinner /> : <PlayIcon weight="fill" />} Start test
            </Button>
          </div>
        </div>
      </div>
    </CandidateShell>
  )
}

function Fact({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div className="rounded-lg border bg-muted/30 px-2 py-2.5">
      <div className="mx-auto mb-1 flex size-5 items-center justify-center text-muted-foreground [&_svg]:size-4">{icon}</div>
      <div className="text-sm font-semibold tabular-nums">{value}</div>
      <div className="text-xs text-muted-foreground">{label}</div>
    </div>
  )
}
