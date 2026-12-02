import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckCircleIcon } from '@phosphor-icons/react'

import { PageHeader } from '@/components/app/app-layout'
import { CategoryRowsEditor } from '@/components/app/category-rows'
import { CopyButton } from '@/components/app/copy-button'
import { ErrorAlert } from '@/components/app/shared'
import { CandidatePicker } from '@/components/app/candidate-picker'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Spinner } from '@/components/ui/spinner'
import { useCategories } from '@/hooks/use-categories'
import { categoryRowProblems, type CategoryRow } from '@/lib/category-rows'
import { fieldErrors } from '@/lib/errors'
import type { CandidateOption, TestProfile } from '@/lib/types'
import { formatCnic, formatDateTime } from '@/lib/utils'
import api from '@/services/api'

interface GeneratedTest {
  test_id: string
  candidate_name: string
  duration_minutes: number
  total_marks: number
  expires_at: string
}

const CUSTOM = ''

export default function TestCreate() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [params] = useSearchParams()
  const categories = useCategories()

  const [profileId, setProfileId] = useState(params.get('profile') ?? CUSTOM)
  const [picked, setPicked] = useState<CandidateOption | null>(null)
  const [pickCleared, setPickCleared] = useState(false)
  const [candidateName, setCandidateName] = useState('')
  const [candidateCnic, setCandidateCnic] = useState('')
  const [duration, setDuration] = useState('30')
  const [rows, setRows] = useState<CategoryRow[]>([{ category_id: '', count: '' }])
  const [showProblems, setShowProblems] = useState(false)
  const [created, setCreated] = useState<GeneratedTest | null>(null)

  const profiles = useQuery({
    queryKey: ['test-profiles'],
    queryFn: async () => (await api.get<{ data: TestProfile[] }>('/test-profiles')).data.data,
  })

  // ?candidate=ID (from a candidate's page) preselects them until the admin picks someone else.
  const linkedId = params.get('candidate')
  const linked = useQuery({
    queryKey: ['candidate', linkedId],
    enabled: Boolean(linkedId),
    queryFn: async () => (await api.get<{ data: CandidateOption }>(`/candidates/${linkedId}`)).data.data,
  })

  // A chosen candidate supplies name and CNIC; otherwise the typed values are used.
  const chosen = picked ?? (pickCleared ? null : (linked.data ?? null))
  const nameValue = chosen ? chosen.name : candidateName
  const cnicValue = (chosen ? chosen.cnic : candidateCnic) ?? ''

  const profile = profiles.data?.find((p) => String(p.id) === profileId)
  const profileRows: CategoryRow[] = profile
    ? profile.categories.map((c) => ({ category_id: String(c.category_id), count: String(c.question_count) }))
    : []
  const effectiveRows = profile ? profileRows : rows
  const problems = categoryRowProblems(effectiveRows, categories.data ?? [])

  const generate = useMutation({
    mutationFn: async () => {
      const candidate = {
        candidate_name: nameValue.trim(),
        candidate_cnic: cnicValue.trim() || null,
        candidate_id: chosen?.id,
      }
      const payload = profile
        ? { ...candidate, test_profile_id: profile.id }
        : {
            ...candidate,
            duration_minutes: Number(duration),
            categories: rows.map((r) => ({ category_id: Number(r.category_id), count: Number(r.count) })),
          }
      return (await api.post<{ data: GeneratedTest }>('/tests/generate', payload)).data.data
    },
    onSuccess: (test) => {
      queryClient.invalidateQueries({ queryKey: ['tests'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard-stats'] })
      setCreated(test)
    },
  })


  const startOver = () => {
    setCreated(null)
    setPicked(null)
    setPickCleared(true)
    setCandidateName('')
    setCandidateCnic('')
    setShowProblems(false)
    generate.reset()
  }

  const errors = fieldErrors(generate.error)
  // CNIC is optional: hiring tests often happen before it's collected.
  const missingCandidate = !nameValue.trim()
  const badCnic = cnicValue !== '' && !/^\d{5}-\d{7}-\d$/.test(cnicValue)

  return (
    <>
      <PageHeader
        title="Create test"
        description="Issue a test to a candidate. They sign in with the Test ID it gives you."
        back={{ to: '/admin/tests', label: 'Tests' }}
      />
      <ErrorAlert error={generate.error && !Object.keys(errors).length ? generate.error : null} />

      <form
        className="grid max-w-2xl gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          setShowProblems(true)
          if (!problems.length && !missingCandidate && !badCnic) generate.mutate()
        }}
      >
        <Card>
          <CardHeader>
            <CardTitle>Candidate</CardTitle>
            <CardDescription>Pick someone from Candidates, or type the details for a one-off test.</CardDescription>
          </CardHeader>
          <CardContent>
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="candidate">Existing candidate</FieldLabel>
                <CandidatePicker
                  id="candidate"
                  value={chosen}
                  onChange={(c) => {
                    setPicked(c)
                    setPickCleared(c === null)
                  }}
                />
                <FieldDescription>
                  Not listed? <Link to="/admin/candidates/new" className="underline hover:text-foreground">Add them</Link> to keep their history, or fill in below.
                </FieldDescription>
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field data-invalid={Boolean(errors.candidate_name) || (showProblems && !nameValue.trim())}>
                  <FieldLabel htmlFor="candidate_name">Name</FieldLabel>
                  <Input id="candidate_name" placeholder="e.g. Ahmed Ali" value={nameValue} readOnly={Boolean(chosen)} onChange={(e) => setCandidateName(e.target.value)} />
                  {errors.candidate_name && <FieldError>{errors.candidate_name[0]}</FieldError>}
                </Field>
                <Field data-invalid={Boolean(errors.candidate_cnic) || (showProblems && badCnic)}>
                  <FieldLabel htmlFor="candidate_cnic">CNIC (optional)</FieldLabel>
                  <Input id="candidate_cnic" placeholder="35202-1234567-1" maxLength={15} value={cnicValue} readOnly={Boolean(chosen)} onChange={(e) => setCandidateCnic(formatCnic(e.target.value))} />
                  {errors.candidate_cnic && <FieldError>{errors.candidate_cnic[0]}</FieldError>}
                </Field>
              </div>
              {showProblems && missingCandidate && <FieldError>Enter the candidate's name.</FieldError>}
              {showProblems && badCnic && <FieldError>CNIC must look like 35202-1234567-1, or leave it blank.</FieldError>}
            </FieldGroup>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Questions and time</CardTitle>
            <CardDescription>Use a profile, or choose categories for this test only.</CardDescription>
          </CardHeader>
          <CardContent>
            <FieldGroup>
              <div className="grid gap-4 sm:grid-cols-[1fr_10rem]">
                <Field>
                  <FieldLabel htmlFor="profile">Profile</FieldLabel>
                  <NativeSelect id="profile" className="w-full" value={profileId} onChange={(e) => setProfileId(e.target.value)}>
                    <NativeSelectOption value={CUSTOM}>Custom — choose categories below</NativeSelectOption>
                    {(profiles.data ?? []).map((p) => (
                      <NativeSelectOption key={p.id} value={String(p.id)}>
                        {p.name} ({p.categories.reduce((s, c) => s + c.question_count, 0)} questions, {p.duration_minutes} min)
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>
                </Field>
                <Field>
                  <FieldLabel htmlFor="duration">Duration (minutes)</FieldLabel>
                  <Input
                    id="duration"
                    type="number"
                    min={1}
                    step={1}
                    value={profile ? String(profile.duration_minutes) : duration}
                    readOnly={Boolean(profile)}
                    onChange={(e) => setDuration(e.target.value)}
                  />
                </Field>
              </div>
              <CategoryRowsEditor rows={effectiveRows} onChange={setRows} categories={categories.data ?? []} disabled={Boolean(profile)} />
              {profile && (
                <FieldDescription>
                  From the profile. To change it, <Link to={`/admin/profiles/${profile.id}/edit`} className="underline hover:text-foreground">edit the profile</Link> or switch to Custom.
                </FieldDescription>
              )}
              {(showProblems || profile) && problems.length > 0 && (
                <ul className="list-disc space-y-0.5 pl-5 text-xs text-destructive">
                  {problems.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
              )}
            </FieldGroup>
          </CardContent>
        </Card>

        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={() => navigate('/admin/tests')}>
            Cancel
          </Button>
          <Button type="submit" disabled={generate.isPending || (Boolean(profile) && problems.length > 0)}>
            {generate.isPending && <Spinner />} Generate test
          </Button>
        </div>
      </form>

      <Dialog open={created !== null} onOpenChange={(open) => !open && navigate('/admin/tests')}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <CheckCircleIcon className="size-5 text-emerald-600 dark:text-emerald-400" weight="fill" /> Test created
            </DialogTitle>
            <DialogDescription>Give {created?.candidate_name} this Test ID. They enter it at the candidate portal.</DialogDescription>
          </DialogHeader>
          {created && (
            <div className="grid gap-3">
              <div className="flex items-center justify-center gap-2 rounded-lg border bg-muted/40 py-4">
                <span className="font-mono text-2xl font-semibold tracking-widest">{created.test_id}</span>
                <CopyButton value={created.test_id} label="Copy test ID" />
              </div>
              <dl className="grid grid-cols-2 gap-2 text-sm">
                <div>
                  <dt className="text-xs text-muted-foreground">Must be started by</dt>
                  <dd className="font-medium">{formatDateTime(created.expires_at)}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Once started</dt>
                  <dd className="font-medium">{created.duration_minutes} minutes</dd>
                </div>
              </dl>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={startOver}>
              Create another
            </Button>
            <Button onClick={() => navigate('/admin/tests')}>Done</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
