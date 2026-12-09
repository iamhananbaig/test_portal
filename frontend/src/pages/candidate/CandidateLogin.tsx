import { useState, type FormEvent } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import axios from 'axios'
import { ArrowLeftIcon, ArrowRightIcon, ClockIcon, LockSimpleIcon } from '@phosphor-icons/react'

import { BrandMark } from '@/components/app/brand'
import { CandidateShell } from '@/components/app/candidate-shell'
import { Button } from '@/components/ui/button'
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { getErrorMessage } from '@/lib/errors'
import { formatCnic, formatDateTime } from '@/lib/utils'
import { candidateApi } from '@/services/api'

type Mode = 'test' | 'employee'

interface EmployeeTest {
  test_id: string
  title: string | null
  status: 'ready' | 'in_progress'
  duration_minutes: number
  question_count: number
  available_from: string | null
  start_by: string | null
  is_open: boolean
}

interface EmployeeTests {
  name: string
  tests: EmployeeTest[]
}

/** Typed text → "ABCD-2345": uppercase letters/digits with the dash added after four characters. */
function formatTestId(input: string): string {
  const raw = input.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8)
  return raw.length > 4 ? `${raw.slice(0, 4)}-${raw.slice(4)}` : raw
}

/** Error text for a failed request; a test that hasn't opened yet says when it opens, in local time. */
function failureMessage(err: unknown): string {
  if (axios.isAxiosError(err) && err.response?.status === 423 && err.response.data?.available_from) {
    return `This test isn't open yet. It opens ${formatDateTime(err.response.data.available_from)}.`
  }
  return getErrorMessage(err, 'Could not reach the server. Check your connection and try again.')
}

export default function CandidateLogin() {
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  // Links in invitation emails / WhatsApp carry the Test ID (?id=ABCD-2345); ?mode=employee opens the employee sign-in.
  const mode: Mode = params.get('mode') === 'employee' && !params.get('id') ? 'employee' : 'test'
  const [testId, setTestId] = useState(() => formatTestId(params.get('id') ?? ''))
  const [employeeId, setEmployeeId] = useState('')
  const [cnic, setCnic] = useState('')
  const [found, setFound] = useState<EmployeeTests | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const switchMode = (next: Mode) => {
    setError('')
    setFound(null)
    setParams(next === 'employee' ? { mode: 'employee' } : {}, { replace: true })
  }

  const open = (id: string, status: string) => navigate(status === 'in_progress' ? `/candidate/${id}/test` : `/candidate/${id}/instructions`)

  const submitTestId = async (e: FormEvent) => {
    e.preventDefault()
    setError('')
    setBusy(true)
    try {
      const { data } = await candidateApi.post<{ status: string; message?: string }>('/candidate/validate', { test_id: testId })
      if (data.status === 'in_progress' || data.status === 'ready') open(testId, data.status)
      else setError(data.message || 'This test cannot be opened.')
    } catch (err) {
      setError(failureMessage(err))
    } finally {
      setBusy(false)
    }
  }

  const submitEmployeeId = async (e?: FormEvent) => {
    e?.preventDefault()
    setError('')
    setBusy(true)
    try {
      const { data } = await candidateApi.post<EmployeeTests>('/candidate/employee-tests', { employee_id: employeeId.trim(), cnic })
      setFound(data)
    } catch (err) {
      setFound(null)
      setError(failureMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <CandidateShell className={found ? 'max-w-md' : undefined}>
      <div className="rounded-xl border bg-card p-6 shadow-sm">
        <BrandMark subtitle="Online assessment" />

        {found ? (
          <EmployeeTestList data={found} busy={busy} error={error} onOpen={open} onRefresh={() => submitEmployeeId()} onBack={() => {
              setFound(null)
              setEmployeeId('')
              setCnic('')
            }} />
        ) : (
          <>
            <h1 className="text-lg font-semibold">Start your test</h1>
            <Tabs value={mode} onValueChange={(v) => switchMode(v as Mode)} className="my-4">
              <TabsList className="w-full">
                <TabsTrigger value="test">Test ID</TabsTrigger>
                <TabsTrigger value="employee">Employee ID</TabsTrigger>
              </TabsList>
            </Tabs>

            {mode === 'test' ? (
              <form onSubmit={submitTestId}>
                <FieldGroup>
                  {error && <p className="rounded-md bg-destructive/10 p-2.5 text-sm text-destructive">{error}</p>}
                  <Field>
                    <FieldLabel htmlFor="test-id">Test ID</FieldLabel>
                    <Input
                      id="test-id"
                      autoFocus
                      autoComplete="off"
                      spellCheck={false}
                      placeholder="ABCD-2345"
                      className="h-9 text-center font-mono text-base tracking-[0.3em]"
                      value={testId}
                      onChange={(e) => setTestId(formatTestId(e.target.value))}
                    />
                    <FieldDescription>The 8-character ID you were given. Letters and numbers only — the dash is added for you.</FieldDescription>
                  </Field>
                  <Button type="submit" size="lg" className="w-full" disabled={busy || testId.length !== 9}>
                    {busy && <Spinner />} Continue
                  </Button>
                </FieldGroup>
              </form>
            ) : (
              <form onSubmit={submitEmployeeId}>
                <FieldGroup>
                  {error && <p className="rounded-md bg-destructive/10 p-2.5 text-sm text-destructive">{error}</p>}
                  <Field>
                    <FieldLabel htmlFor="employee-id">Employee ID</FieldLabel>
                    <Input
                      id="employee-id"
                      autoFocus
                      autoComplete="off"
                      spellCheck={false}
                      className="h-9 text-center font-mono text-base"
                      value={employeeId}
                      onChange={(e) => setEmployeeId(e.target.value)}
                    />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="employee-cnic">CNIC</FieldLabel>
                    <Input
                      id="employee-cnic"
                      autoComplete="off"
                      inputMode="numeric"
                      placeholder="35202-1234567-1"
                      className="h-9 text-center font-mono text-base"
                      value={cnic}
                      onChange={(e) => setCnic(formatCnic(e.target.value))}
                    />
                    <FieldDescription>Current employees: enter your employee ID and CNIC to see the tests assigned to you.</FieldDescription>
                  </Field>
                  <Button type="submit" size="lg" className="w-full" disabled={busy || !employeeId.trim() || cnic.length !== 15}>
                    {busy && <Spinner />} Find my tests
                  </Button>
                </FieldGroup>
              </form>
            )}
          </>
        )}
      </div>
    </CandidateShell>
  )
}

function EmployeeTestList({
  data,
  busy,
  error,
  onOpen,
  onRefresh,
  onBack,
}: {
  data: EmployeeTests
  busy: boolean
  error: string
  onOpen: (testId: string, status: string) => void
  onRefresh: () => void
  onBack: () => void
}) {
  const waiting = data.tests.some((t) => !t.is_open)

  return (
    <div className="grid gap-4">
      <div>
        <p className="text-sm text-muted-foreground">Welcome,</p>
        <h1 className="text-lg font-semibold">{data.name}</h1>
        <p className="text-sm text-muted-foreground">
          {data.tests.length === 1 ? 'You have one test.' : `You have ${data.tests.length} tests.`}
        </p>
      </div>
      {error && <p className="rounded-md bg-destructive/10 p-2.5 text-sm text-destructive">{error}</p>}

      <ul className="grid gap-2">
        {data.tests.map((t) => (
          <li key={t.test_id} className="rounded-lg border p-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="truncate font-medium">{t.title ?? 'Online test'}</div>
                <div className="text-xs text-muted-foreground">
                  {t.question_count} questions · {t.duration_minutes} min · <span className="font-mono">{t.test_id}</span>
                </div>
              </div>
              {t.status === 'in_progress' ? (
                <Button size="sm" onClick={() => onOpen(t.test_id, t.status)}>
                  Continue <ArrowRightIcon />
                </Button>
              ) : t.is_open ? (
                <Button size="sm" onClick={() => onOpen(t.test_id, t.status)}>
                  Open <ArrowRightIcon />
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
        ))}
      </ul>

      <div className="flex justify-between gap-2">
        <Button variant="ghost" size="sm" onClick={onBack}>
          <ArrowLeftIcon /> Not you?
        </Button>
        {waiting && (
          <Button variant="outline" size="sm" disabled={busy} onClick={onRefresh}>
            {busy && <Spinner />} Check again
          </Button>
        )}
      </div>
    </div>
  )
}
