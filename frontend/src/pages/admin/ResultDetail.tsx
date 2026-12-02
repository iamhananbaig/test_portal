import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import { CheckIcon, PencilLineIcon, XIcon } from '@phosphor-icons/react'

import { PageHeader } from '@/components/app/app-layout'
import { ZoomableImage } from '@/components/app/image-lightbox'
import { Score } from '@/components/app/score'
import { ErrorAlert, Loading, Stat, StatusBadge } from '@/components/app/shared'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Progress } from '@/components/ui/progress'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { cn, formatDateTime, formatMarks, percent } from '@/lib/utils'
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
}

interface ResultResponse {
  test: TestInfo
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

export default function ResultDetail() {
  const { id } = useParams<{ id: string }>()
  const [filter, setFilter] = useState<Filter>('all')

  const query = useQuery({
    queryKey: ['result', id],
    queryFn: async () => (await api.get<ResultResponse>(`/results/${id}`)).data,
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

  return (
    <>
      <PageHeader
        title={test.candidate_name}
        description={
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-mono">{test.test_id}</span>
            <span>· {test.candidate_cnic}</span>
            <StatusBadge status={test.status} />
          </span>
        }
        back={{ to: '/admin/results', label: 'Results' }}
      >
        {pending && (
          <Button size="sm" nativeButton={false} render={<Link to={`/admin/marking/${test.id}`} />}>
            <PencilLineIcon /> Mark descriptive answers
          </Button>
        )}
      </PageHeader>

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

      {categories.length > 0 && (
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

      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">Answers</h2>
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
                  <div className="text-xs text-muted-foreground">
                    Q{n} · {q.category}
                  </div>
                  <OutcomeLabel outcome={o} awarded={q.awarded_marks} max={q.marks} />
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

function OutcomeLabel({ outcome, awarded, max }: { outcome: Outcome; awarded: number | null; max: number }) {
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
    descriptive: awarded === null ? 'Not marked yet' : 'Marked',
  }
  return (
    <span className={cn('flex shrink-0 items-center gap-1.5 text-xs font-medium', styles[outcome])}>
      {label[outcome]} · {marks}
    </span>
  )
}
