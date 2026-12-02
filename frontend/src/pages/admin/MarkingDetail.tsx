import { useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckCircleIcon } from '@phosphor-icons/react'

import { PageHeader } from '@/components/app/app-layout'
import { ConfirmDialog } from '@/components/app/confirm-dialog'
import { ZoomableImage } from '@/components/app/image-lightbox'
import { TestIdLink } from '@/components/app/test-id-link'
import { ErrorAlert, Loading } from '@/components/app/shared'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { FieldError } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Progress } from '@/components/ui/progress'
import { Spinner } from '@/components/ui/spinner'
import { errorMessage } from '@/lib/errors'
import { toast } from '@/lib/toast'
import type { Page } from '@/lib/types'
import { formatMarks } from '@/lib/utils'
import api from '@/services/api'

interface TestInfo {
  id: number
  test_id: string
  candidate_name: string
  candidate_cnic: string
  total_marks: number
  status: string
}

interface DescriptiveQuestion {
  question_id: number
  text: string
  max_marks: number
  category: string
  display_order: number
  descriptive_answer: string | null
  answer_image_path: string | null
  awarded_marks: number | null
}

interface MarkingResponse {
  test: TestInfo
  questions: DescriptiveQuestion[]
}

/** "" = not marked yet; otherwise the problem with the value, or null when it's valid. */
function markProblem(value: string, max: number): string | null {
  if (value === '') return null
  const n = Number(value)
  if (Number.isNaN(n)) return 'Enter a number.'
  if (n < 0 || n > max) return `Between 0 and ${formatMarks(max)}.`
  return null
}

export default function MarkingDetail() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [marks, setMarks] = useState<Record<number, string>>({})
  const [dirty, setDirty] = useState(false)
  const [confirming, setConfirming] = useState(false)

  const query = useQuery({
    queryKey: ['marking', id],
    queryFn: async () => (await api.get<MarkingResponse>(`/marking/${id}`)).data,
    retry: false,
  })

  const loadedRef = useRef<string | null>(null)
  useEffect(() => {
    if (!query.data || loadedRef.current === id) return
    loadedRef.current = id ?? null
    setMarks(
      Object.fromEntries(query.data.questions.map((q) => [q.question_id, q.awarded_marks !== null ? String(q.awarded_marks) : ''])),
    )
    setDirty(false)
  }, [query.data, id])

  const questions = query.data?.questions ?? []
  const entered = questions.filter((q) => marks[q.question_id] !== '' && marks[q.question_id] !== undefined)
  const problems = questions.some((q) => markProblem(marks[q.question_id] ?? '', q.max_marks))
  const allMarked = entered.length === questions.length && !problems
  const descriptiveTotal = entered.reduce((s, q) => s + Number(marks[q.question_id] || 0), 0)
  const descriptiveMax = questions.reduce((s, q) => s + q.max_marks, 0)

  const payload = () => entered.map((q) => ({ question_id: q.question_id, awarded_marks: Number(marks[q.question_id]) }))

  const save = useMutation({
    mutationFn: () => api.put(`/marking/${id}`, { marks: payload() }),
    onSuccess: () => {
      setDirty(false)
      queryClient.invalidateQueries({ queryKey: ['marking', id] })
      toast.success('Marks saved', 'You can come back and finish later.')
    },
    onError: (e) => toast.error(errorMessage(e)),
  })

  const finalize = useMutation({
    mutationFn: async () => {
      await api.put(`/marking/${id}`, { marks: payload() })
      await api.post(`/marking/${id}/finalize`)
      // Go straight to the next test waiting in the queue, if any.
      const next = await api.get<Page<{ id: number }>>('/marking/pending', { params: { per_page: 1 } })
      return next.data.data[0]?.id ?? null
    },
    onSuccess: (nextId) => {
      setDirty(false)
      queryClient.invalidateQueries({ queryKey: ['marking-pending'] })
      queryClient.invalidateQueries({ queryKey: ['results'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard-stats'] })
      toast.success('Result finalised', `${query.data?.test.candidate_name}'s result is complete.`)
      navigate(nextId ? `/admin/marking/${nextId}` : '/admin/marking')
    },
    onError: (e) => toast.error(errorMessage(e)),
  })

  if (query.isPending) return <Loading />
  if (!query.data) {
    return (
      <>
        <PageHeader title="Marking" back={{ to: '/admin/marking', label: 'Marking' }} />
        <ErrorAlert error={query.error} />
      </>
    )
  }

  const test = query.data.test

  return (
    <>
      <PageHeader
        title={`Mark ${test.candidate_name}`}
        description={
          <>
            <TestIdLink id={test.id} testId={test.test_id} /> · {test.candidate_cnic} · {questions.length} descriptive answer
            {questions.length === 1 ? '' : 's'} to mark. MCQs are already graded.
          </>
        }
        back={{ to: '/admin/marking', label: 'Marking' }}
      />

      <div className="sticky top-12 z-10 -mx-4 mb-4 border-b bg-background/95 px-4 py-2 backdrop-blur md:-mx-6 md:px-6">
        <div className="flex flex-wrap items-center gap-3">
          <div className="min-w-40 flex-1">
            <div className="mb-1 flex justify-between text-xs text-muted-foreground">
              <span>
                {entered.length} of {questions.length} marked
              </span>
              <span className="tabular-nums">
                {formatMarks(descriptiveTotal)} / {formatMarks(descriptiveMax)} marks
              </span>
            </div>
            <Progress value={questions.length ? (entered.length / questions.length) * 100 : 0} />
          </div>
          <Button variant="outline" size="sm" disabled={!dirty || problems || !entered.length || save.isPending} onClick={() => save.mutate()}>
            {save.isPending && <Spinner />} Save draft
          </Button>
          <Button size="sm" disabled={!allMarked || finalize.isPending} onClick={() => setConfirming(true)}>
            {finalize.isPending && <Spinner />} <CheckCircleIcon /> Save & finalise
          </Button>
        </div>
      </div>

      <div className="grid max-w-4xl gap-4">
        {questions.map((q, i) => {
          const value = marks[q.question_id] ?? ''
          const problem = markProblem(value, q.max_marks)
          const set = (v: string) => {
            setMarks((prev) => ({ ...prev, [q.question_id]: v }))
            setDirty(true)
          }
          return (
            <Card key={q.question_id}>
              <CardHeader>
                <CardTitle>
                  Answer {i + 1} of {questions.length}
                </CardTitle>
                <CardDescription>
                  {q.category} · Question {q.display_order} · up to {formatMarks(q.max_marks)} marks
                </CardDescription>
                <CardAction className="flex items-center gap-1">
                  <Button type="button" size="xs" variant="ghost" onClick={() => set('0')}>
                    0
                  </Button>
                  <Button type="button" size="xs" variant="ghost" onClick={() => set(String(q.max_marks))}>
                    Full
                  </Button>
                  <Input
                    type="number"
                    min={0}
                    max={q.max_marks}
                    step={0.5}
                    className="w-20 text-right tabular-nums"
                    aria-label={`Marks for answer ${i + 1}`}
                    aria-invalid={Boolean(problem)}
                    placeholder="—"
                    value={value}
                    onChange={(e) => set(e.target.value)}
                  />
                  <span className="text-xs text-muted-foreground">/ {formatMarks(q.max_marks)}</span>
                </CardAction>
              </CardHeader>
              <CardContent className="grid gap-3">
                <p className="text-sm whitespace-pre-wrap">{q.text}</p>
                <div className="rounded-md border bg-muted/40 p-3">
                  <div className="mb-1 text-xs font-medium text-muted-foreground">Candidate's answer</div>
                  {q.descriptive_answer || q.answer_image_path ? (
                    <>
                      {q.descriptive_answer && <p className="text-sm whitespace-pre-wrap">{q.descriptive_answer}</p>}
                      {q.answer_image_path && (
                        <ZoomableImage src={`/storage/${q.answer_image_path}`} alt="Answer attachment" className="mt-2 max-h-56" />
                      )}
                    </>
                  ) : (
                    <p className="text-sm text-muted-foreground italic">No answer given.</p>
                  )}
                </div>
                {problem && <FieldError>{problem}</FieldError>}
              </CardContent>
            </Card>
          )
        })}
      </div>

      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={`Finalise ${test.candidate_name}'s result?`}
        description={`Descriptive marks total ${formatMarks(descriptiveTotal)} of ${formatMarks(descriptiveMax)}. Once finalised the result is complete and marks can no longer be changed here.`}
        confirmLabel="Finalise"
        onConfirm={() => finalize.mutate()}
      />
    </>
  )
}
