import { useState, type FormEvent } from 'react'
import { Navigate, useNavigate, useSearchParams } from 'react-router'
import axios from 'axios'

import { BrandMark } from '@/components/app/brand'
import { CandidateShell } from '@/components/app/candidate-shell'
import { Button } from '@/components/ui/button'
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { getErrorMessage } from '@/lib/errors'
import { getEmployeeSession, setEmployeeSession } from '@/lib/employee-session'
import { formatCnic, formatDateTime } from '@/lib/utils'
import { candidateApi } from '@/services/api'

type Mode = 'test' | 'employee'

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
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const switchMode = (next: Mode) => {
    setError('')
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

  const submitEmployeeId = async (e: FormEvent) => {
    e.preventDefault()
    setError('')
    setBusy(true)
    try {
      const session = { employee_id: employeeId.trim(), cnic }
      await candidateApi.post('/candidate/employee-tests', session)
      setEmployeeSession(session)
      navigate('/candidate/employee')
    } catch (err) {
      setError(failureMessage(err))
    } finally {
      setBusy(false)
    }
  }

  // Already signed in as an employee in this tab (and not following a Test ID link): go to "My tests".
  if (mode === 'employee' && getEmployeeSession()) return <Navigate to="/candidate/employee" replace />

  return (
    <CandidateShell>
      <div className="rounded-xl border bg-card p-6 shadow-sm">
        <BrandMark subtitle="Online assessment" />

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
                  <FieldDescription>Current employees: enter your employee ID and CNIC to see your tests and past results.</FieldDescription>
                </Field>
                <Button type="submit" size="lg" className="w-full" disabled={busy || !employeeId.trim() || cnic.length !== 15}>
                  {busy && <Spinner />} Sign in
                </Button>
              </FieldGroup>
            </form>
          )}
      </div>
    </CandidateShell>
  )
}
