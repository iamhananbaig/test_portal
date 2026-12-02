import { useState, type FormEvent } from 'react'
import { useNavigate, useSearchParams } from 'react-router'

import { BrandMark } from '@/components/app/brand'
import { CandidateShell } from '@/components/app/candidate-shell'
import { Button } from '@/components/ui/button'
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'
import { getErrorMessage } from '@/lib/errors'
import { candidateApi } from '@/services/api'

/** Typed text → "ABCD-2345": uppercase letters/digits with the dash added after four characters. */
function formatTestId(input: string): string {
  const raw = input.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8)
  return raw.length > 4 ? `${raw.slice(0, 4)}-${raw.slice(4)}` : raw
}

export default function CandidateLogin() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  // Links in invitation emails / WhatsApp carry the Test ID (?id=ABCD-2345).
  const [testId, setTestId] = useState(() => formatTestId(params.get('id') ?? ''))
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setError('')
    setBusy(true)
    try {
      const { data } = await candidateApi.post<{ status: string; message?: string }>('/candidate/validate', { test_id: testId })
      if (data.status === 'in_progress') navigate(`/candidate/${testId}/test`)
      else if (data.status === 'ready') navigate(`/candidate/${testId}/instructions`)
      else setError(data.message || 'This test cannot be opened.')
    } catch (err) {
      setError(getErrorMessage(err, 'Could not reach the server. Check your connection and try again.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <CandidateShell>
      <div className="rounded-xl border bg-card p-6 shadow-sm">
        <BrandMark subtitle="Candidate assessment" />
        <h1 className="text-lg font-semibold">Start your test</h1>
        <p className="mb-4 text-sm text-muted-foreground">Enter the Test ID you were given by the hiring team.</p>
        <form onSubmit={handleSubmit}>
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
              <FieldDescription>8 characters. Letters and numbers only — the dash is added for you.</FieldDescription>
            </Field>
            <Button type="submit" size="lg" className="w-full" disabled={busy || testId.length !== 9}>
              {busy && <Spinner />} Continue
            </Button>
          </FieldGroup>
        </form>
      </div>
    </CandidateShell>
  )
}
