import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  ArrowsOutIcon,
  CheckCircleIcon,
  CircleNotchIcon,
  ClockIcon,
  FlagIcon,
  ImageIcon,
  ListNumbersIcon,
  WarningCircleIcon,
  XIcon,
} from '@phosphor-icons/react'
import axios from 'axios'

import { ThemeToggle } from '@/components/app/candidate-shell'
import { ZoomableImage } from '@/components/app/image-lightbox'
import { Loading } from '@/components/app/shared'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Kbd } from '@/components/ui/kbd'
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Spinner } from '@/components/ui/spinner'
import { Textarea } from '@/components/ui/textarea'
import { candidateHome } from '@/lib/employee-session'
import { getErrorMessage } from '@/lib/errors'
import { cn, formatMarks } from '@/lib/utils'
import { candidateApi } from '@/services/api'
import { useIntegrityLog } from '@/hooks/use-integrity-log'
import { toast } from '@/lib/toast'

interface QuestionOption {
  id: number
  label: string
  text: string
  image_path: string | null
}

interface Question {
  id: number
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
  is_flagged: boolean
}

interface PendingAnswer {
  selectedOptionId: number | null
  descriptiveAnswer: string | null
  /** File to upload, 'remove' to delete the saved image, undefined to leave it untouched. */
  image?: File | 'remove'
}

interface TestData {
  require_fullscreen?: boolean
  questions: Question[]
  remaining_seconds: number
  candidate_name: string
  test_id: string
}

export default function CandidateTest() {
  const { testId } = useParams<{ testId: string }>()
  const navigate = useNavigate()

  const [data, setData] = useState<TestData | null>(null)
  const [currentIndex, setCurrentIndex] = useState(0)
  const [remainingSeconds, setRemainingSeconds] = useState(0)
  const [saveStatus, setSaveStatus] = useState<'saved' | 'saving' | 'unsaved'>('saved')
  const [showSubmitConfirm, setShowSubmitConfirm] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [submitError, setSubmitError] = useState('')
  const [loading, setLoading] = useState(true)
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [imagePreviews, setImagePreviews] = useState<Record<number, string>>({})
  const answerImageRef = useRef<HTMLInputElement>(null)

  const countdownRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const abortRef = useRef<AbortController | null>(null)
  const deadlineRef = useRef<number | null>(null)
  const finishedRef = useRef(false)

  // --- Save queue -----------------------------------------------------------------------
  // Latest unsent edit per question. Every question keeps its own entry, so answering Q2
  // quickly after Q1 never cancels Q1's save.
  const pendingRef = useRef<Map<number, PendingAnswer>>(new Map())
  // Per-question promise chain: saves for one question go out strictly in order, so a slow
  // older request can never overwrite a newer answer on the server.
  const chainsRef = useRef<Map<number, Promise<boolean>>>(new Map())
  const inflightRef = useRef(0)
  const failedRef = useRef<Set<number>>(new Set())
  const flushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const finish = useCallback(() => {
    if (finishedRef.current) return
    finishedRef.current = true
    localStorage.removeItem(`test_${testId}_index`)
    navigate(`/candidate/${testId}/complete`)
  }, [testId, navigate])

  const syncDeadline = useCallback((seconds: number) => {
    deadlineRef.current = Date.now() + seconds * 1000
    setRemainingSeconds(Math.max(0, seconds))
  }, [])

  const refreshSaveStatus = useCallback(() => {
    if (inflightRef.current > 0) setSaveStatus('saving')
    else if (pendingRef.current.size > 0 || failedRef.current.size > 0) setSaveStatus('unsaved')
    else setSaveStatus('saved')
  }, [])

  useEffect(() => {
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    let cancelled = false

    async function load() {
      try {
        const res = await candidateApi.get(`/candidate/${testId}/questions`, {
          signal: controller.signal,
        })

        if (!cancelled) {
          setData(res.data)
          syncDeadline(res.data.remaining_seconds)

          const savedIndex = localStorage.getItem(`test_${testId}_index`)
          if (savedIndex !== null) {
            const idx = parseInt(savedIndex, 10)
            if (idx >= 0 && idx < res.data.questions.length) {
              setCurrentIndex(idx)
            }
          }
        }
      } catch (err: unknown) {
        if (axios.isCancel(err)) return
        if (axios.isAxiosError(err) && err.response?.status === 408) {
          finish()
          return
        }
        if (!cancelled) setError(getErrorMessage(err, 'Failed to load questions'))
      }
      if (!cancelled) setLoading(false)
    }

    load()

    return () => {
      cancelled = true
    }
  }, [testId, finish, syncDeadline])

  // sendAnswer (retry) and flushPending reference each other; break the cycle through a ref.
  const flushRef = useRef<() => Promise<boolean>>(async () => true)
  const scheduleFlush = useCallback((delay: number) => {
    if (flushTimerRef.current) clearTimeout(flushTimerRef.current)
    flushTimerRef.current = setTimeout(() => {
      flushTimerRef.current = null
      void flushRef.current()
    }, delay)
  }, [])

  const sendAnswer = useCallback(
    (questionId: number, answer: PendingAnswer): Promise<boolean> => {
      const previous = chainsRef.current.get(questionId) ?? Promise.resolve(true)

      const next = previous.then(async () => {
        if (finishedRef.current) return false
        inflightRef.current++
        refreshSaveStatus()
        try {
          let res
          if (answer.image instanceof File) {
            const formData = new FormData()
            formData.append('question_id', String(questionId))
            if (answer.selectedOptionId) formData.append('selected_option_id', String(answer.selectedOptionId))
            if (answer.descriptiveAnswer) formData.append('descriptive_answer', answer.descriptiveAnswer)
            formData.append('answer_image', answer.image)
            // PHP only parses multipart bodies on POST, so spoof the PUT.
            formData.append('_method', 'PUT')
            res = await candidateApi.post(`/candidate/${testId}/answer`, formData, {
              headers: { 'Content-Type': 'multipart/form-data' },
            })
          } else {
            res = await candidateApi.put(`/candidate/${testId}/answer`, {
              question_id: questionId,
              selected_option_id: answer.selectedOptionId,
              descriptive_answer: answer.descriptiveAnswer,
              ...(answer.image === 'remove' ? { remove_answer_image: true } : {}),
            })
          }

          failedRef.current.delete(questionId)
          if (answer.image !== undefined) {
            const savedImagePath: string | null = res.data.answer_image_path ?? null
            setData((prev) =>
              prev && {
                ...prev,
                questions: prev.questions.map((q) =>
                  q.id === questionId ? { ...q, answer_image_path: savedImagePath } : q,
                ),
              },
            )
            setImagePreviews((prev) => {
              if (!(questionId in prev)) return prev
              URL.revokeObjectURL(prev[questionId])
              const rest = { ...prev }
              delete rest[questionId]
              return rest
            })
          }
          return true
        } catch (err: unknown) {
          if (axios.isAxiosError(err) && err.response?.status === 408) {
            finish()
            return false
          }
          // Validation errors won't succeed on retry; anything else (network, 5xx, 429) is
          // re-queued unless the candidate has already made a newer edit to this question.
          const status = axios.isAxiosError(err) ? err.response?.status : undefined
          if (status !== 422) {
            failedRef.current.add(questionId)
            if (!pendingRef.current.has(questionId)) {
              pendingRef.current.set(questionId, answer)
            }
            scheduleFlush(3000)
          }
          return false
        } finally {
          inflightRef.current--
          refreshSaveStatus()
        }
      })

      chainsRef.current.set(questionId, next)
      return next
    },
    [testId, finish, refreshSaveStatus, scheduleFlush],
  )

  /** Send every pending edit now. Resolves true only if all saves (including earlier in-flight ones) succeeded. */
  const flushPending = useCallback(async (): Promise<boolean> => {
    if (flushTimerRef.current) {
      clearTimeout(flushTimerRef.current)
      flushTimerRef.current = null
    }
    const entries = [...pendingRef.current.entries()]
    pendingRef.current.clear()
    entries.forEach(([questionId, answer]) => sendAnswer(questionId, answer))
    refreshSaveStatus()

    const results = await Promise.all([...chainsRef.current.values()])
    return results.every(Boolean) && failedRef.current.size === 0 && pendingRef.current.size === 0
  }, [sendAnswer, refreshSaveStatus])

  useEffect(() => {
    flushRef.current = flushPending
  }, [flushPending])

  const queueAnswer = useCallback(
    (questionId: number, answer: PendingAnswer, delay: number) => {
      const existing = pendingRef.current.get(questionId)
      // A pending image action must survive a later text edit to the same question.
      const image = answer.image !== undefined ? answer.image : existing?.image
      pendingRef.current.set(questionId, { ...answer, image })
      refreshSaveStatus()
      scheduleFlush(delay)
    },
    [refreshSaveStatus, scheduleFlush],
  )

  useEffect(() => {
    return () => {
      abortRef.current?.abort()
      if (flushTimerRef.current) clearTimeout(flushTimerRef.current)
    }
  }, [])

  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      if (finishedRef.current) return
      // Best effort: push anything pending before the tab goes away.
      void flushPending()
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', handler)
    return () => window.removeEventListener('beforeunload', handler)
  }, [flushPending])

  // --- Timer --------------------------------------------------------------------------
  // Remaining time is derived from an absolute deadline (not decremented per tick), so
  // background-tab timer throttling can't make the clock drift, and it is re-synced with
  // the server periodically and whenever the tab becomes visible again.
  const hasData = data !== null

  useEffect(() => {
    if (loading || !hasData) return

    const resync = async () => {
      try {
        const res = await candidateApi.get(`/candidate/${testId}/time`)
        if (res.data.status !== 'in_progress') {
          finish()
          return
        }
        syncDeadline(res.data.remaining_seconds)
      } catch {
        /* keep local estimate */
      }
    }

    const interval = setInterval(resync, 30_000)
    const onVisible = () => {
      if (document.visibilityState === 'visible') void resync()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearInterval(interval)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [loading, hasData, testId, finish, syncDeadline])

  const expirySubmitRef = useRef(false)

  useEffect(() => {
    if (loading || !hasData) return
    if (remainingSeconds > 0 || expirySubmitRef.current) return
    expirySubmitRef.current = true

    const submitOnExpiry = async () => {
      // Server accepts saves for a short grace period after the deadline.
      await flushPending()
      try {
        await candidateApi.post(`/candidate/${testId}/submit`)
      } catch {
        /* server may have already auto-submitted */
      }
      finish()
    }
    void submitOnExpiry()
  }, [remainingSeconds, loading, hasData, testId, finish, flushPending])

  const isActive = remainingSeconds > 0

  useEffect(() => {
    if (loading || !hasData || !isActive) return

    countdownRef.current = setInterval(() => {
      if (deadlineRef.current === null) return
      setRemainingSeconds(Math.max(0, Math.ceil((deadlineRef.current - Date.now()) / 1000)))
    }, 1000)

    return () => {
      if (countdownRef.current) clearInterval(countdownRef.current)
    }
  }, [loading, hasData, isActive])

  const formatTime = (seconds: number) => {
    const h = Math.floor(seconds / 3600)
    const m = Math.floor((seconds % 3600) / 60)
    const s = seconds % 60
    return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`
  }

  const handleAnswerChange = useCallback(
    (questionId: number, selectedOptionId: number | null, descriptiveAnswer: string | null) => {
      setData((prev) => {
        if (!prev) return prev
        return {
          ...prev,
          questions: prev.questions.map((q) =>
            q.id === questionId
              ? { ...q, selected_option_id: selectedOptionId, descriptive_answer: descriptiveAnswer }
              : q,
          ),
        }
      })

      // MCQ clicks save almost immediately; typing is debounced.
      queueAnswer(questionId, { selectedOptionId, descriptiveAnswer }, selectedOptionId !== null ? 300 : 1000)
    },
    [queueAnswer],
  )

  const handleFlag = async (questionId: number) => {
    try {
      const { data: body } = await candidateApi.put(`/candidate/${testId}/flag`, {
        question_id: questionId,
      })
      setData((prev) => {
        if (!prev) return prev
        return {
          ...prev,
          questions: prev.questions.map((q) =>
            q.id === questionId ? { ...q, is_flagged: body.is_flagged } : q,
          ),
        }
      })
    } catch {
      // silent
    }
  }

  const handleSubmit = async () => {
    setSubmitting(true)
    try {
      const allSaved = await flushPending()
      if (!allSaved && !finishedRef.current) {
        setSubmitError('Some answers could not be saved. Check your connection and try again.')
        return
      }
      if (finishedRef.current) return

      await candidateApi.post(`/candidate/${testId}/submit`)
      finish()
    } catch (err: unknown) {
      setSubmitError(getErrorMessage(err, 'Failed to submit'))
    } finally {
      setSubmitting(false)
    }
  }

  const handleAnswerImageSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (answerImageRef.current) answerImageRef.current.value = ''
    if (!file || !currentQuestion) return

    const questionId = currentQuestion.id
    setImagePreviews((prev) => {
      if (prev[questionId]) URL.revokeObjectURL(prev[questionId])
      return { ...prev, [questionId]: URL.createObjectURL(file) }
    })

    queueAnswer(
      questionId,
      {
        selectedOptionId: currentQuestion.selected_option_id,
        descriptiveAnswer: currentQuestion.descriptive_answer,
        image: file,
      },
      0,
    )
  }

  const handleAnswerImageRemove = () => {
    if (!currentQuestion) return
    const questionId = currentQuestion.id

    setImagePreviews((prev) => {
      if (!prev[questionId]) return prev
      URL.revokeObjectURL(prev[questionId])
      const rest = { ...prev }
      delete rest[questionId]
      return rest
    })
    setData((prev) =>
      prev && {
        ...prev,
        questions: prev.questions.map((q) => (q.id === questionId ? { ...q, answer_image_path: null } : q)),
      },
    )

    queueAnswer(
      questionId,
      {
        selectedOptionId: currentQuestion.selected_option_id,
        descriptiveAnswer: currentQuestion.descriptive_answer,
        image: 'remove',
      },
      0,
    )
  }

  const goToQuestion = (index: number) => {
    // Don't leave an edit sitting in the debounce window when moving on.
    void flushPending()
    setCurrentIndex(index)
    localStorage.setItem(`test_${testId}_index`, index.toString())
    setSidebarOpen(false)
  }

  const currentQuestion = data?.questions[currentIndex]
  const answeredCount =
    data?.questions.filter((q) => q.selected_option_id || q.descriptive_answer).length ?? 0
  const flaggedCount = data?.questions.filter((q) => q.is_flagged).length ?? 0
  const isWarning = remainingSeconds <= 300 && remainingSeconds > 0

  // Keyboard: A–D / 1–4 answer the current MCQ, ←/→ move, F flags. Ignored while typing.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!data || !currentQuestion || showSubmitConfirm || e.ctrlKey || e.metaKey || e.altKey) return
      const target = e.target as HTMLElement
      if (target.closest('input, textarea, [contenteditable="true"], [role="dialog"]')) return
      const key = e.key.toLowerCase()
      if (key === 'arrowright' && currentIndex < data.questions.length - 1) goToQuestion(currentIndex + 1)
      else if (key === 'arrowleft' && currentIndex > 0) goToQuestion(currentIndex - 1)
      else if (key === 'f') void handleFlag(currentQuestion.id)
      else if (currentQuestion.type === 'mcq') {
        const index = 'abcd'.indexOf(key) >= 0 ? 'abcd'.indexOf(key) : '1234'.indexOf(key)
        const option = index >= 0 ? currentQuestion.options[index] : undefined
        if (option) handleAnswerChange(currentQuestion.id, option.id, null)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const { allowNextBlur, logEvent } = useIntegrityLog({
    testId,
    active: !loading && hasData && remainingSeconds > 0,
    questionNumber: () => currentIndex + 1,
    onLeftAndReturned: (seconds) =>
      toast.warning('You left the test', `Away for ${seconds < 60 ? `${seconds}s` : `${Math.round(seconds / 60)} min`}. Leaving the test window is recorded.`),
  })

  const fullscreenRequired = Boolean(data?.require_fullscreen) && remainingSeconds > 0
  const [isFullscreen, setIsFullscreen] = useState(() => Boolean(document.fullscreenElement))
  useEffect(() => {
    if (!fullscreenRequired) return
    const onChange = () => {
      const now = Boolean(document.fullscreenElement)
      setIsFullscreen(now)
      if (!now) logEvent('fullscreen_exit')
    }
    document.addEventListener('fullscreenchange', onChange)
    return () => document.removeEventListener('fullscreenchange', onChange)
  }, [fullscreenRequired, logEvent])

  const enterFullscreen = () => {
    document.documentElement.requestFullscreen?.().catch(() => toast.error('Full screen was blocked', 'Allow full screen for this site, then try again.'))
  }

  if (loading) return <Loading label="Loading your test…" />

  if (error) {
    return (
      <div className="flex min-h-svh items-center justify-center bg-muted/30 p-4">
        <div className="max-w-sm text-center">
          <WarningCircleIcon className="mx-auto mb-3 size-8 text-destructive" />
          <p className="text-sm">{error}</p>
          <Button variant="outline" className="mt-4" nativeButton={false} render={<Link to={candidateHome()} />}>
            Back
          </Button>
        </div>
      </div>
    )
  }

  if (!data || !currentQuestion) return null

  const isAnswered = (q: Question) => Boolean(q.selected_option_id || q.descriptive_answer || q.answer_image_path)
  const unanswered = data.questions.map((q, i) => (isAnswered(q) ? -1 : i)).filter((i) => i >= 0)
  const flagged = data.questions.map((q, i) => (q.is_flagged ? i : -1)).filter((i) => i >= 0)
  const isCritical = remainingSeconds <= 60
  const isLast = currentIndex === data.questions.length - 1

  // Group the navigator by section, keeping question order.
  const sections: { category: string; items: { q: Question; index: number }[] }[] = []
  data.questions.forEach((q, index) => {
    const last = sections[sections.length - 1]
    if (last && last.category === q.category) last.items.push({ q, index })
    else sections.push({ category: q.category, items: [{ q, index }] })
  })

  const navigator = (
    <div className="grid gap-4">
      <div className="grid grid-cols-2 gap-2 text-center text-xs">
        <div className="rounded-md border px-2 py-1.5">
          <div className="text-sm font-semibold tabular-nums">
            {answeredCount}/{data.questions.length}
          </div>
          <div className="text-muted-foreground">answered</div>
        </div>
        <div className="rounded-md border px-2 py-1.5">
          <div className="text-sm font-semibold tabular-nums">{flaggedCount}</div>
          <div className="text-muted-foreground">flagged</div>
        </div>
      </div>
      {sections.map((section) => (
        <div key={section.category}>
          <div className="mb-1.5 text-xs font-medium text-muted-foreground">{section.category}</div>
          <div className="grid grid-cols-6 gap-1.5">
            {section.items.map(({ q, index }) => (
              <button
                key={q.id}
                type="button"
                onClick={() => goToQuestion(index)}
                aria-label={`Question ${index + 1}${isAnswered(q) ? ', answered' : ''}${q.is_flagged ? ', flagged' : ''}`}
                aria-current={index === currentIndex ? 'step' : undefined}
                className={cn(
                  'relative flex aspect-square items-center justify-center rounded-md border text-xs font-medium tabular-nums transition-colors',
                  index === currentIndex
                    ? 'border-primary bg-primary text-primary-foreground'
                    : isAnswered(q)
                      ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-800 hover:bg-emerald-500/25 dark:text-emerald-300'
                      : 'hover:bg-muted',
                )}
              >
                {index + 1}
                {q.is_flagged && <FlagIcon weight="fill" className="absolute -top-1 -right-1 size-3 text-amber-500" />}
              </button>
            ))}
          </div>
        </div>
      ))}
      <div className="grid gap-1 border-t pt-3 text-xs text-muted-foreground">
        <span className="flex items-center gap-2">
          <span className="size-3 rounded-sm border border-emerald-500/40 bg-emerald-500/15" /> Answered
        </span>
        <span className="flex items-center gap-2">
          <span className="size-3 rounded-sm border" /> Not answered
        </span>
        <span className="flex items-center gap-2">
          <FlagIcon weight="fill" className="size-3 text-amber-500" /> Flagged for review
        </span>
        <p className="mt-2 rounded-md border border-amber-500/30 bg-amber-500/10 p-2 text-amber-800 dark:text-amber-300">
          Stay on this page. Switching tabs or windows, and copy/paste, are recorded and shown to the hiring team.
        </p>
        <div className="mt-2 hidden gap-1 border-t pt-3 lg:grid">
          <span className="font-medium">Keyboard</span>
          <span className="flex items-center gap-1">
            <Kbd>A</Kbd>–<Kbd>D</Kbd> choose an answer
          </span>
          <span className="flex items-center gap-1">
            <Kbd>←</Kbd>
            <Kbd>→</Kbd> previous / next
          </span>
          <span className="flex items-center gap-1">
            <Kbd>F</Kbd> flag for review
          </span>
        </div>
      </div>
    </div>
  )

  return (
    <div className="flex min-h-svh flex-col bg-muted/30">
      <header className="sticky top-0 z-30 flex h-12 items-center gap-2 border-b bg-background/95 px-3 backdrop-blur">
        <Button variant="ghost" size="icon" className="md:hidden" aria-label="Question list" onClick={() => setSidebarOpen(true)}>
          <ListNumbersIcon />
        </Button>
        <div className="min-w-0 leading-tight">
          <div className="truncate text-sm font-semibold">{data.candidate_name}</div>
          <div className="font-mono text-[0.65rem] text-muted-foreground">{data.test_id}</div>
        </div>
        <div className="flex-1" />
        <SaveIndicator status={saveStatus} />
        <div
          role="timer"
          aria-live={isWarning ? 'polite' : 'off'}
          title="Time remaining"
          className={cn(
            'flex items-center gap-1.5 rounded-md px-2 py-1 font-mono text-sm font-semibold tabular-nums',
            isCritical ? 'animate-pulse bg-destructive/15 text-destructive' : isWarning ? 'bg-amber-500/15 text-amber-700 dark:text-amber-400' : 'bg-muted',
          )}
        >
          <ClockIcon className="size-4" />
          {formatTime(remainingSeconds)}
        </div>
        <ThemeToggle />
        <Button size="sm" onClick={() => setShowSubmitConfirm(true)}>
          Submit
        </Button>
      </header>

      <div className="flex flex-1">
        <aside className="sticky top-12 hidden h-[calc(100svh-3rem)] w-64 shrink-0 overflow-y-auto border-r bg-background p-4 md:block">{navigator}</aside>
        <Sheet open={sidebarOpen} onOpenChange={setSidebarOpen}>
          <SheetContent side="left" className="w-72 overflow-y-auto p-4">
            <SheetHeader className="p-0 pb-2">
              <SheetTitle>Questions</SheetTitle>
            </SheetHeader>
            {navigator}
          </SheetContent>
        </Sheet>

        <main className="relative min-w-0 flex-1 px-4 py-6 md:px-8">
          {fullscreenRequired && !isFullscreen && (
            // The questions stay hidden until the test is back in full screen; the timer keeps running.
            <div className="absolute inset-0 z-20 flex items-start justify-center bg-background/95 px-4 pt-24 backdrop-blur-md">
              <div className="max-w-sm rounded-xl border bg-card p-6 text-center shadow-sm">
                <ArrowsOutIcon className="mx-auto mb-3 size-8 text-primary" />
                <h2 className="font-semibold">This test runs in full screen</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  Questions are hidden until you return to full screen. Leaving full screen is recorded. Your timer keeps running.
                </p>
                <Button className="mt-4" onClick={enterFullscreen}>
                  <ArrowsOutIcon /> Enter full screen
                </Button>
              </div>
            </div>
          )}
          <div className="mx-auto max-w-3xl">
            <div className="mb-3 flex items-center justify-between gap-2">
              <div className="text-sm">
                <span className="font-semibold">
                  Question {currentIndex + 1} of {data.questions.length}
                </span>
                <span className="text-muted-foreground">
                  {' '}
                  · {currentQuestion.category} · {formatMarks(currentQuestion.marks)} {Number(currentQuestion.marks) === 1 ? 'mark' : 'marks'}
                </span>
              </div>
              <Button
                variant={currentQuestion.is_flagged ? 'secondary' : 'ghost'}
                size="sm"
                aria-pressed={currentQuestion.is_flagged}
                onClick={() => handleFlag(currentQuestion.id)}
                className={cn(currentQuestion.is_flagged && 'text-amber-700 dark:text-amber-400')}
              >
                <FlagIcon weight={currentQuestion.is_flagged ? 'fill' : 'regular'} />
                {currentQuestion.is_flagged ? 'Flagged' : 'Flag for review'}
              </Button>
            </div>

            <div className="mb-4 rounded-xl border bg-card p-5 shadow-xs">
              <p className="text-[0.95rem] leading-relaxed whitespace-pre-wrap">{currentQuestion.text}</p>
              {currentQuestion.image_path && (
                <ZoomableImage src={`/storage/${currentQuestion.image_path}`} alt="Question image" className="mt-3 max-h-80" />
              )}
            </div>

            {currentQuestion.type === 'mcq' ? (
              <div role="radiogroup" aria-label="Answer options" className="grid gap-2">
                {currentQuestion.options.map((option) => {
                  const selected = currentQuestion.selected_option_id === option.id
                  return (
                    <label
                      key={option.id}
                      className={cn(
                        'flex cursor-pointer items-start gap-3 rounded-xl border bg-card p-3.5 transition-colors',
                        selected ? 'border-primary bg-primary/5 ring-1 ring-primary' : 'hover:border-foreground/20 hover:bg-muted/40',
                      )}
                    >
                      <input
                        type="radio"
                        className="sr-only"
                        name={`question_${currentQuestion.id}`}
                        checked={selected}
                        onChange={() => handleAnswerChange(currentQuestion.id, option.id, null)}
                      />
                      <span
                        className={cn(
                          'flex size-6 shrink-0 items-center justify-center rounded-full border text-xs font-semibold',
                          selected ? 'border-primary bg-primary text-primary-foreground' : 'text-muted-foreground',
                        )}
                      >
                        {option.label}
                      </span>
                      <span className="flex-1 pt-0.5 text-sm">{option.text}</span>
                      {option.image_path && <ZoomableImage src={`/storage/${option.image_path}`} alt={`Option ${option.label}`} className="max-h-20" />}
                    </label>
                  )
                })}
              </div>
            ) : (
              <div className="rounded-xl border bg-card p-3 shadow-xs">
                <Textarea
                  value={currentQuestion.descriptive_answer || ''}
                  onChange={(e) => handleAnswerChange(currentQuestion.id, null, e.target.value)}
                  placeholder="Type your answer here…"
                  rows={10}
                  aria-label="Your answer"
                  className="resize-y border-0 shadow-none focus-visible:ring-0"
                />
                <div className="mt-2 flex flex-wrap items-center gap-3 border-t pt-2">
                  <input ref={answerImageRef} type="file" accept="image/jpeg,image/png" onChange={handleAnswerImageSelect} className="hidden" />
                  {imagePreviews[currentQuestion.id] || currentQuestion.answer_image_path ? (
                    <div className="relative">
                      <ZoomableImage
                        src={imagePreviews[currentQuestion.id] || `/storage/${currentQuestion.answer_image_path}`}
                        alt="Your attached image"
                        className="max-h-32"
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="icon-xs"
                        className="absolute -top-2 -right-2 rounded-full bg-background"
                        aria-label="Remove attached image"
                        onClick={handleAnswerImageRemove}
                      >
                        <XIcon />
                      </Button>
                    </div>
                  ) : (
                    <Button type="button" variant="ghost" size="sm" onClick={() => {
                        allowNextBlur()
                        answerImageRef.current?.click()
                      }}>
                      <ImageIcon /> Attach an image
                    </Button>
                  )}
                  <span className="text-xs text-muted-foreground">Optional — e.g. a photo of working. JPG or PNG, up to 5 MB.</span>
                </div>
              </div>
            )}

            <div className="mt-6 flex items-center justify-between gap-2 pb-8">
              <Button variant="outline" onClick={() => goToQuestion(currentIndex - 1)} disabled={currentIndex === 0}>
                <ArrowLeftIcon /> Previous
              </Button>
              {isLast ? (
                <Button onClick={() => setShowSubmitConfirm(true)}>
                  Review & submit <CheckCircleIcon data-icon="inline-end" />
                </Button>
              ) : (
                <Button onClick={() => goToQuestion(currentIndex + 1)}>
                  Next <ArrowRightIcon data-icon="inline-end" />
                </Button>
              )}
            </div>
          </div>
        </main>
      </div>

      <Dialog
        open={showSubmitConfirm}
        onOpenChange={(open) => {
          if (submitting) return
          setShowSubmitConfirm(open)
          if (!open) setSubmitError('')
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Submit your test?</DialogTitle>
            <DialogDescription>
              You've answered {answeredCount} of {data.questions.length} questions. Once submitted you can't change your answers.
            </DialogDescription>
          </DialogHeader>
          {(unanswered.length > 0 || flagged.length > 0) && (
            <div className="grid gap-2 text-sm">
              {unanswered.length > 0 && (
                <QuestionJumpList
                  label="Not answered"
                  indexes={unanswered}
                  onPick={(i) => {
                    setShowSubmitConfirm(false)
                    goToQuestion(i)
                  }}
                />
              )}
              {flagged.length > 0 && (
                <QuestionJumpList
                  label="Flagged"
                  indexes={flagged}
                  onPick={(i) => {
                    setShowSubmitConfirm(false)
                    goToQuestion(i)
                  }}
                />
              )}
            </div>
          )}
          {submitError && <p className="rounded-md bg-destructive/10 p-2.5 text-sm text-destructive">{submitError}</p>}
          <DialogFooter>
            <Button variant="outline" disabled={submitting} onClick={() => setShowSubmitConfirm(false)}>
              Keep working
            </Button>
            <Button disabled={submitting} onClick={handleSubmit}>
              {submitting && <Spinner />} Submit test
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function SaveIndicator({ status }: { status: 'saved' | 'saving' | 'unsaved' }) {
  return (
    <span className="hidden items-center gap-1 text-xs sm:flex" aria-live="polite">
      {status === 'saving' && (
        <>
          <CircleNotchIcon className="size-3.5 animate-spin text-muted-foreground" />
          <span className="text-muted-foreground">Saving…</span>
        </>
      )}
      {status === 'saved' && (
        <>
          <CheckCircleIcon className="size-3.5 text-emerald-600 dark:text-emerald-400" />
          <span className="text-muted-foreground">Saved</span>
        </>
      )}
      {status === 'unsaved' && (
        <>
          <WarningCircleIcon className="size-3.5 text-amber-600 dark:text-amber-400" />
          <span className="text-amber-700 dark:text-amber-400">Not saved yet</span>
        </>
      )}
    </span>
  )
}

function QuestionJumpList({ label, indexes, onPick }: { label: string; indexes: number[]; onPick: (index: number) => void }) {
  return (
    <div>
      <div className="mb-1 text-xs font-medium text-muted-foreground">
        {label} ({indexes.length})
      </div>
      <div className="flex flex-wrap gap-1">
        {indexes.map((i) => (
          <Button key={i} size="xs" variant="outline" onClick={() => onPick(i)}>
            {i + 1}
          </Button>
        ))}
      </div>
    </div>
  )
}
