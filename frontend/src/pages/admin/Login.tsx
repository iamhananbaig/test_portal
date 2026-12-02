import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router'

import { BrandMark } from '@/components/app/brand'
import { Button } from '@/components/ui/button'
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'
import { useAuth } from '@/context/useAuth'
import { getErrorMessage } from '@/lib/errors'

export default function Login() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const { login } = useAuth()
  const navigate = useNavigate()

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setError('')
    setBusy(true)
    try {
      await login(email, password)
      navigate('/admin')
    } catch (err: unknown) {
      setError(getErrorMessage(err, 'Invalid credentials'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex min-h-svh items-center justify-center bg-muted/30 p-4">
      <div className="w-full max-w-sm rounded-xl border bg-card p-6 shadow-sm">
        <BrandMark subtitle="Candidate assessments" />
        <h1 className="text-lg font-semibold">Sign in</h1>
        <p className="mb-4 text-sm text-muted-foreground">Administrator access to tests, marking and results.</p>
        <form onSubmit={handleSubmit}>
          <FieldGroup>
            {error && <p className="rounded-md bg-destructive/10 p-2.5 text-sm text-destructive">{error}</p>}
            <Field>
              <FieldLabel htmlFor="email">Email</FieldLabel>
              <Input id="email" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus />
            </Field>
            <Field>
              <FieldLabel htmlFor="password">Password</FieldLabel>
              <Input id="password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
            </Field>
            <Button type="submit" className="w-full" disabled={busy}>
              {busy && <Spinner />} Sign in
            </Button>
          </FieldGroup>
        </form>
        <p className="mt-4 text-center text-xs text-muted-foreground">
          Taking a test? <Link to="/candidate" className="hover:text-foreground hover:underline">Go to the candidate portal</Link>
        </p>
      </div>
    </div>
  )
}
