import { useEffect, useState } from 'react'
import { Link, useLocation, useParams } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import { BroadcastIcon, CheckIcon, ClockIcon, FlagIcon, HourglassIcon, PencilLineIcon, XIcon } from '@phosphor-icons/react'

import { PageHeader } from '@/components/app/app-layout'
import { CopyButton } from '@/components/app/copy-button'
import { ShareTest } from '@/components/app/share-test'
import { tones } from '@/components/app/tones'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Field, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'
import { useCan } from '@/hooks/use-can'
import { errorMessage } from '@/lib/errors'
import { toast } from '@/lib/toast'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { IntegrityCard, type Integrity } from '@/components/app/integrity-card'
import { ZoomableImage } from '@/components/app/image-lightbox'
import { Score } from '@/components/app/score'
import { ErrorAlert, Loading, Stat, StatusBadge } from '@/components/app/shared'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Progress } from '@/components/ui/progress'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { cn, formatDateTime, formatMarks, percent, toLocalInput } from '@/lib/utils'
import api from '@/services/api'

interface TestInfo {
  id: number
  test_id: string
  candidate_name: string
  candidate_cnic: string
  duration_minutes: number
  total_marks: number
  status: string
  started_at: string | null
  submitted_at: string | null
  submission_method: string | null
  title: string | null
  available_from: string | null
  expires_at: string | null
  pass_percent: number | null
  passed: boolean | null
  require_fullscreen: boolean
  invited_at: string | null
  candidate_id: number | null
  candidate_email: string | null
  candidate_phone: string | null
  /** Seconds left at the moment of the request; only while in progress. */
  remaining_seconds: number | null
}

interface Progress {
  total: number
  answered: number
  provisional_mcq_marks: number
  provisional_correct: number
  mcq_total_marks: number
  flagged: number
  last_activity_at: string | null
}

interface ResultInfo {
  mcq_marks: number
  descriptive_marks: number
  total_obtained: number
  is_finalized: boolean
}

interface CategoryBreakdown {
  category: string
  total_marks: number
  obtained_marks: number
}

interface QuestionOption {
  id: number
  label: string
  text: string
  image_path: string | null
  is_correct: boolean
}

interface Question {
  question_id: number
  text: string
  image_path: string | null
  type: 'mcq' | 'descriptive'
  marks: number
  category: string
  display_order: number
  options: QuestionOption[]
  selected_option_id: number | null
  descriptive_answer: string | null
  answer_image_path: string | null
  awarded_marks: number | null
  is_flagged: boolean
  answered_at: string | null
}

interface ResultResponse {
  test: TestInfo
  progress: Progress
  integrity: Integrity
  result: ResultInfo | null
  category_breakdown: CategoryBreakdown[]
  questions: Question[]
}

type Filter = 'all' | 'wrong' | 'unanswered' | 'descriptive'

type Outcome = 'correct' | 'wrong' | 'unanswered' | 'descriptive'

function outcome(q: Question): Outcome {
  if (q.type === 'descriptive') return 'descriptive'
  if (q.selected_option_id === null) return 'unanswered'
  return q.options.find((o) => o.id === q.selected_option_id)?.is_correct ? 'correct' : 'wrong'
}

/** "1h 05m" between two timestamps. */
function elapsed(from: string | null, to: string | null): string {
  if (!from || !to) return '—'
  const mins = Math.max(0, Math.round((new Date(to).getTime() - new Date(from).getTime()) / 60000))
  return mins >= 60 ? `${Math.floor(mins / 60)}h ${String(mins % 60).padStart(2, '0')}m` : `${mins} min`
}

export default function TestDetail() {
  const { id } = useParams<{ id: string }>()
  const { pathname } = useLocation()
  const can = useCan()
  const [filter, setFilter] = useState<Filter>('all')

  const query = useQuery({
    queryKey: ['result', id],
    queryFn: async () => (await api.get<ResultResponse>(`/results/${id}`)).data,
    // While the candidate is answering, refresh every 10 s so progress is live.
    refetchInterval: (q) => (q.state.data?.test.status === 'in_progress' ? 10_000 : false),
    refetchIntervalInBackground: false,
  })

  if (query.isPending) return <Loading />
  if (!query.data) return <ErrorAlert error={query.error} />

  const { test, result, category_breakdown: categories, questions } = query.data
  const outcomes = questions.map(outcome)
  const count = (o: Outcome) => outcomes.filter((x) => x === o).length
  const mcqTotal = questions.filter((q) => q.type === 'mcq').length
  const shown = questions.filter((q, i) =>
    filter === 'all' ? true : filter === 'wrong' ? outcomes[i] === 'wrong' : filter === 'unanswered' ? outcomes[i] === 'unanswered' : q.type === 'descriptive',
  )
  const pending = test.status === 'pending_review'
  const live = test.status === 'in_progress'
  const notStarted = test.status === 'ready' || test.status === 'expired'
  const finished = !live && !notStarted
  const back = pathname.startsWith('/admin/results') ? { to: '/admin/results', label: 'Results' } : { to: '/admin/tests', label: 'Tests' }

  return (
    <>
      <PageHeader
        title={test.candidate_name}
        description={
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="inline-flex items-center gap-0.5 font-mono">
              {test.test_id}
              <CopyButton value={test.test_id} label="Copy test ID" />
            </span>
            {test.title && <span>· {test.title}</span>}
            {test.candidate_cnic && <span>· {test.candidate_cnic}</span>}
            <StatusBadge status={test.status} />
            {test.passed !== null && (
              <span className={cn('inline-flex h-5 items-center rounded px-1.5 text-[0.7rem] font-semibold', test.passed ? tones.green : tones.red)}>
                {test.passed ? 'Passed' : 'Failed'} · pass mark {formatMarks(test.pass_percent)}%
              </span>
            )}
          </span>
        }
        back={back}
      >
        {pending && can('mark') && (
          <Button size="sm" nativeButton={false} render={<Link to={`/admin/marking/${test.id}`} />}>
            <PencilLineIcon /> Mark descriptive answers
          </Button>
        )}
      </PageHeader>

      {live && <LiveProgress test={test} progress={query.data.progress} fetchedAt={query.dataUpdatedAt} />}
      {notStarted && <NotStarted test={test} />}
      {live && <IntegrityCard integrity={query.data.integrity} live />}

      {finished && (
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Stat
          label={pending ? 'Score so far' : 'Score'}
          value={<Score obtained={result?.total_obtained ?? null} total={test.total_marks} />}
          tone={pending ? 'warning' : undefined}
          hint={pending ? 'Descriptive answers not yet marked' : undefined}
        />
        <Stat label="MCQ" value={`${formatMarks(result?.mcq_marks)} marks`} hint={`${count('correct')} of ${mcqTotal} correct`} />
        <Stat label="Descriptive" value={`${formatMarks(result?.descriptive_marks)} marks`} hint={`${count('descriptive')} question${count('descriptive') === 1 ? '' : 's'}`} />
        <Stat label="Time taken" value={elapsed(test.started_at, test.submitted_at)} hint={`of ${test.duration_minutes} min allowed`} />
        <Stat
          label="Submitted"
          value={test.submission_method === 'auto' ? 'When time ran out' : 'By the candidate'}
          hint={formatDateTime(test.submitted_at)}
        />
      </div>
      )}

      {finished && categories.length > 0 && (
        <Card className="mb-4">
          <CardHeader>
            <CardTitle>By category</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {categories.map((c) => {
              const pct = percent(c.obtained_marks, c.total_marks) ?? 0
              return (
                <div key={c.category}>
                  <div className="mb-1 flex justify-between text-sm">
                    <span className="font-medium">{c.category}</span>
                    <span className="text-muted-foreground tabular-nums">
                      {formatMarks(c.obtained_marks)} / {formatMarks(c.total_marks)} · {pct}%
                    </span>
                  </div>
                  <Progress value={pct} />
                </div>
              )
            })}
          </CardContent>
        </Card>
      )}

      {finished && <IntegrityCard integrity={query.data.integrity} />}

      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">{notStarted ? 'Questions in this test' : live ? 'Answers so far' : 'Answers'}</h2>
        <Tabs value={filter} onValueChange={(v) => setFilter(v as Filter)}>
          <TabsList>
            <TabsTrigger value="all">All {questions.length}</TabsTrigger>
            <TabsTrigger value="wrong">Wrong {count('wrong')}</TabsTrigger>
            <TabsTrigger value="unanswered">Unanswered {count('unanswered')}</TabsTrigger>
            <TabsTrigger value="descriptive">Descriptive {count('descriptive')}</TabsTrigger>
          </TabsList>
        </Tabs>
      </div>

      <div className="grid max-w-4xl gap-3">
        {shown.length === 0 && <p className="rounded-lg border py-8 text-center text-sm text-muted-foreground">Nothing here.</p>}
        {shown.map((q) => {
          const o = outcome(q)
          const n = questions.indexOf(q) + 1
          return (
            <Card key={q.question_id} size="sm">
              <CardContent className="grid gap-2">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    Q{n} · {q.category}
                    {q.is_flagged && (
                      <span className="inline-flex items-center gap-0.5 text-amber-700 dark:text-amber-400">
                        <FlagIcon weight="fill" className="size-3" /> flagged
                      </span>
                    )}
                    {live && q.answered_at && <span>· saved {formatDateTime(q.answered_at)}</span>}
                  </div>
                  {!notStarted && <OutcomeLabel outcome={o} awarded={q.awarded_marks} max={q.marks} live={live} />}
                </div>
                <p className="text-sm whitespace-pre-wrap">{q.text}</p>
                {q.image_path && <ZoomableImage src={`/storage/${q.image_path}`} alt="Question image" className="max-h-48" />}

                {q.type === 'mcq' ? (
                  <ul className="grid gap-1">
                    {q.options.map((opt) => {
                      const selected = opt.id === q.selected_option_id
                      return (
                        <li
                          key={opt.id}
                          className={cn(
                            'flex items-center gap-2 rounded-md border px-2.5 py-1.5 text-sm',
                            opt.is_correct && 'border-emerald-500/40 bg-emerald-500/10',
                            selected && !opt.is_correct && 'border-destructive/40 bg-destructive/10',
                          )}
                        >
                          <span className="w-4 font-medium text-muted-foreground">{opt.label}</span>
                          <span className="flex-1">{opt.text}</span>
                          {opt.image_path && <ZoomableImage src={`/storage/${opt.image_path}`} alt={`Option ${opt.label}`} className="max-h-10" />}
                          {selected && <span className="text-xs font-medium">Candidate's answer</span>}
                          {opt.is_correct && <CheckIcon className="size-4 text-emerald-600 dark:text-emerald-400" weight="bold" />}
                          {selected && !opt.is_correct && <XIcon className="size-4 text-destructive" weight="bold" />}
                        </li>
                      )
                    })}
                  </ul>
                ) : (
                  <div className="rounded-md border bg-muted/40 p-3">
                    {q.descriptive_answer || q.answer_image_path ? (
                      <>
                        {q.descriptive_answer && <p className="text-sm whitespace-pre-wrap">{q.descriptive_answer}</p>}
                        {q.answer_image_path && <ZoomableImage src={`/storage/${q.answer_image_path}`} alt="Answer attachment" className="mt-2 max-h-48" />}
                      </>
                    ) : (
                      <p className="text-sm text-muted-foreground italic">No answer given.</p>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>
          )
        })}
      </div>
    </>
  )
}

function OutcomeLabel({ outcome, awarded, max, live }: { outcome: Outcome; awarded: number | null; max: number; live?: boolean }) {
  const marks = (
    <span className="tabular-nums">
      {awarded === null ? '—' : formatMarks(awarded)} / {formatMarks(max)}
    </span>
  )
  const styles: Record<Outcome, string> = {
    correct: 'text-emerald-700 dark:text-emerald-400',
    wrong: 'text-destructive',
    unanswered: 'text-muted-foreground',
    descriptive: awarded === null ? 'text-amber-700 dark:text-amber-400' : 'text-foreground',
  }
  const label: Record<Outcome, string> = {
    correct: 'Correct',
    wrong: 'Wrong',
    unanswered: 'Not answered',
    descriptive: awarded === null ? (live ? 'Descriptive' : 'Not marked yet') : 'Marked',
  }
  // Marks are only written on submission, so while live show the provisional MCQ marks.
  if (live) {
    const provisional = outcome === 'correct' ? max : outcome === 'descriptive' ? null : 0
    return (
      <span className={cn('flex shrink-0 items-center gap-1.5 text-xs font-medium', styles[outcome])}>
        {outcome === 'unanswered' ? 'Not answered yet' : label[outcome]}
        {provisional !== null && (
          <span className="tabular-nums" title="Provisional — final marks are recorded on submission">
            · {formatMarks(provisional)} / {formatMarks(max)} (provisional)
          </span>
        )}
      </span>
    )
  }
  return (
    <span className={cn('flex shrink-0 items-center gap-1.5 text-xs font-medium', styles[outcome])}>
      {label[outcome]} · {marks}
    </span>
  )
}

/** Ticks once a second (for live countdowns). */
function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!active) return
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [active])
  return now
}

function formatClock(seconds: number): string {
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  const s = seconds % 60
  return `${h ? `${h}:` : ''}${String(m).padStart(h ? 2 : 1, '0')}:${String(s).padStart(2, '0')}`
}

/** Live view of a test the candidate is taking right now (data refreshes every 10 s). */
function LiveProgress({ test, progress, fetchedAt }: { test: TestInfo; progress: Progress; fetchedAt: number }) {
  const now = useNow(true)
  const remaining = Math.max(0, (test.remaining_seconds ?? 0) - Math.floor((now - fetchedAt) / 1000))
  const pct = progress.total ? Math.round((progress.answered / progress.total) * 100) : 0
  const idleMins = progress.last_activity_at ? Math.floor((now - new Date(progress.last_activity_at).getTime()) / 60000) : null

  return (
    <Card className="mb-4 border-amber-500/40">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <BroadcastIcon className="size-4 animate-pulse text-amber-600 dark:text-amber-400" /> In progress — updating live
        </CardTitle>
      </CardHeader>
      <CardContent className="grid gap-4">
        <div>
          <div className="mb-1 flex justify-between text-sm">
            <span>
              <span className="font-semibold tabular-nums">{progress.answered}</span> of {progress.total} answered
            </span>
            <span className="text-muted-foreground tabular-nums">{pct}%</span>
          </div>
          <Progress value={pct} />
        </div>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          <Stat
            label="Provisional score"
            value={<Score obtained={progress.provisional_mcq_marks} total={test.total_marks} />}
            hint={`${progress.provisional_correct} MCQ correct so far${progress.mcq_total_marks < test.total_marks ? ' · descriptive marked later' : ''}`}
          />
          <Stat
            label="Time left"
            value={<span className="inline-flex items-center gap-1 font-mono"><ClockIcon className="size-4" />{formatClock(remaining)}</span>}
            tone={remaining <= 300 ? 'warning' : undefined}
            hint={`of ${test.duration_minutes} min · ends ${formatDateTime(test.expires_at)}`}
          />
          <Stat label="Started" value={formatDateTime(test.started_at)} />
          <Stat label="Flagged" value={progress.flagged} hint="Marked to revisit" />
          <Stat
            label="Last saved answer"
            value={progress.last_activity_at ? (idleMins === 0 ? 'Just now' : `${idleMins} min ago`) : 'Nothing yet'}
            tone={idleMins !== null && idleMins >= 10 ? 'warning' : undefined}
            hint={idleMins !== null && idleMins >= 10 ? 'No activity for a while' : undefined}
          />
        </div>
        <p className="text-xs text-muted-foreground">
          Scores here are provisional — what the candidate would get if they submitted now. Final marks are recorded when they submit or time runs out.
        </p>
      </CardContent>
    </Card>
  )
}

/** A test that hasn't been started (or expired unstarted): start-by deadline, extend, and send the Test ID. */
function NotStarted({ test }: { test: TestInfo }) {
  const can = useCan()
  const expired = test.status === 'expired'
  const [now] = useState(() => Date.now())
  const notOpen = !expired && test.available_from !== null && new Date(test.available_from).getTime() > now
  const [extending, setExtending] = useState(false)

  return (
    <Card className="mb-4">
      <CardContent className="grid gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <HourglassIcon className="size-6 text-muted-foreground" />
          <div className="flex-1">
            <div className="font-medium">{expired ? 'Expired before it was started' : notOpen ? 'Scheduled' : 'Waiting for the candidate to start'}</div>
            <div className="text-sm text-muted-foreground">
              {expired
                ? `The start window ended ${formatDateTime(test.expires_at)}. Extend it to let them start.`
                : notOpen
                  ? `Opens ${formatDateTime(test.available_from)}; must be started by ${formatDateTime(test.expires_at)}. Once started they get ${test.duration_minutes} minutes.`
                  : `They have until ${formatDateTime(test.expires_at)} to start. Once started they get ${test.duration_minutes} minutes.`}
            </div>
          </div>
          {can('manage') && (
            <Button size="sm" variant={expired ? 'default' : 'outline'} onClick={() => setExtending(true)}>
              <ClockIcon /> {expired ? 'Reopen / extend' : 'Extend'}
            </Button>
          )}
        </div>
        {!expired && can('manage') && <ShareTest test={test} />}
      </CardContent>
      {extending && <ExtendDialog test={test} onClose={() => setExtending(false)} />}
    </Card>
  )
}

function ExtendDialog({ test, onClose }: { test: TestInfo; onClose: () => void }) {
  const queryClient = useQueryClient()
  const [openedAt] = useState(() => Date.now())
  const [value, setValue] = useState(() => toLocalInput(new Date(Math.max(openedAt, new Date(test.expires_at ?? openedAt).getTime()) + 24 * 3600_000)))

  const extend = useMutation({
    mutationFn: () => api.post(`/tests/${test.id}/extend`, { start_by: new Date(value).toISOString() }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['result', String(test.id)] })
      queryClient.invalidateQueries({ queryKey: ['tests'] })
      toast.success('Start window extended', `${test.test_id} can be started until ${formatDateTime(new Date(value).toISOString())}.`)
      onClose()
    },
    onError: (e) => toast.error(errorMessage(e)),
  })

  const quick = (hours: number) => setValue(toLocalInput(new Date(openedAt + hours * 3600_000)))

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Extend {test.test_id}</DialogTitle>
          <DialogDescription>Give {test.candidate_name} more time to start. The test itself still lasts {test.duration_minutes} minutes once started.</DialogDescription>
        </DialogHeader>
        <Field>
          <FieldLabel htmlFor="extend-to">Must be started by</FieldLabel>
          <Input id="extend-to" type="datetime-local" min={toLocalInput(new Date(openedAt))} value={value} onChange={(e) => setValue(e.target.value)} />
        </Field>
        <div className="flex flex-wrap gap-1.5">
          {[
            ['+1 day', 24],
            ['+3 days', 72],
            ['+1 week', 168],
          ].map(([label, hours]) => (
            <Button key={label} size="xs" variant="outline" onClick={() => quick(Number(hours))}>
              {label}
            </Button>
          ))}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={extend.isPending || !value} onClick={() => extend.mutate()}>
            {extend.isPending && <Spinner />} Extend
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
