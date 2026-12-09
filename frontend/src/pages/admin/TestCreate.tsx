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
import { formatCnic, formatDateTime, toLocalInput } from '@/lib/utils'
import { ShareTest } from '@/components/app/share-test'
import { Switch } from '@/components/ui/switch'
import axios from 'axios'
import api from '@/services/api'

interface GeneratedTest {
  id: number
  test_id: string
  candidate_name: string
  duration_minutes: number
  total_marks: number
  title: string | null
  available_from: string | null
  expires_at: string
}

interface ActiveTestConflict {
  message: string
  active_test: { id: number; test_id: string; status: string }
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
  const [opensAt, setOpensAt] = useState('')
  const [startBy, setStartBy] = useState('')
  // "Now" for default deadlines, fixed when the page opens so renders stay stable.
  const [openedAt] = useState(() => Date.now())
  const [passPercent, setPassPercent] = useState('')
  const [shuffle, setShuffle] = useState(true)
  const [fullscreen, setFullscreen] = useState(false)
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
    mutationFn: async ({ force = false }: { force?: boolean } = {}) => {
      const candidate = {
        candidate_name: nameValue.trim(),
        candidate_cnic: cnicValue.trim() || null,
        candidate_id: chosen?.id,
      }
      const common = {
        ...candidate,
        force,
        available_from: opensAt ? new Date(opensAt).toISOString() : undefined,
        start_by: startBy ? new Date(startBy).toISOString() : undefined,
      }
      const payload = profile
        ? { ...common, test_profile_id: profile.id }
        : {
            ...common,
            duration_minutes: Number(duration),
            pass_percent: passPercent === '' ? null : Number(passPercent),
            shuffle_options: shuffle,
            require_fullscreen: fullscreen,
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
  const conflict =
    axios.isAxiosError(generate.error) && generate.error.response?.status === 409 ? (generate.error.response.data as ActiveTestConflict) : null
  const windowHours = profile?.start_window_hours ?? 24
  const windowStart = opensAt ? new Date(opensAt).getTime() : openedAt
  const defaultStartBy = new Date(windowStart + windowHours * 3600_000)
  const badWindow = Boolean(opensAt && startBy && new Date(startBy) <= new Date(opensAt))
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
      <ErrorAlert error={generate.error && !conflict && !Object.keys(errors).length ? generate.error : null} />
      {conflict && (
        <div className="mb-4 flex max-w-2xl flex-wrap items-center justify-between gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm">
          <span>{conflict.message} Issue another one anyway?</span>
          <span className="flex gap-2">
            <Button size="sm" variant="outline" nativeButton={false} render={<Link to={`/admin/tests/${conflict.active_test.id}`} />}>
              Open {conflict.active_test.test_id}
            </Button>
            <Button size="sm" disabled={generate.isPending} onClick={() => generate.mutate({ force: true })}>
              Create anyway
            </Button>
          </span>
        </div>
      )}

      <form
        className="grid max-w-2xl gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          setShowProblems(true)
          if (!problems.length && !missingCandidate && !badCnic) generate.mutate({})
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

        <Card>
          <CardHeader>
            <CardTitle>Rules</CardTitle>
            <CardDescription>{profile ? `From the “${profile.name}” profile, except the start window.` : 'For this test only.'}</CardDescription>
          </CardHeader>
          <CardContent>
            <FieldGroup>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field>
                  <FieldLabel htmlFor="opens-at">Opens at</FieldLabel>
                  <Input id="opens-at" type="datetime-local" value={opensAt} onChange={(e) => setOpensAt(e.target.value)} />
                  <FieldDescription>{opensAt ? "Can't be started before this." : 'Blank: can be started straight away.'}</FieldDescription>
                </Field>
                <Field data-invalid={badWindow || Boolean(errors.start_by) || undefined}>
                  <FieldLabel htmlFor="start-by">Must be started by</FieldLabel>
                  <Input
                    id="start-by"
                    type="datetime-local"
                    min={toLocalInput(new Date(Math.max(openedAt, windowStart)))}
                    value={startBy}
                    aria-invalid={badWindow || undefined}
                    onChange={(e) => setStartBy(e.target.value)}
                  />
                  <FieldDescription>
                    {badWindow
                      ? 'Must be after the opening time.'
                      : `${startBy ? 'Custom deadline.' : `Default ${formatDateTime(defaultStartBy.toISOString())} (${windowHours} hours after it opens).`} Can be extended later.`}
                  </FieldDescription>
                  {errors.start_by && <FieldError>{errors.start_by[0]}</FieldError>}
                </Field>
                <Field>
                  <FieldLabel htmlFor="pass-mark">Pass mark %</FieldLabel>
                  <Input
                    id="pass-mark"
                    type="number"
                    min={0}
                    max={100}
                    placeholder="None"
                    value={profile ? (profile.pass_percent !== null ? String(profile.pass_percent) : '') : passPercent}
                    readOnly={Boolean(profile)}
                    onChange={(e) => setPassPercent(e.target.value)}
                  />
                </Field>
              </div>
              <label className="flex items-center gap-3 text-sm">
                <Switch checked={profile ? profile.shuffle_options : shuffle} disabled={Boolean(profile)} onCheckedChange={setShuffle} />
                Shuffle answer options per candidate
              </label>
              <label className="flex items-center gap-3 text-sm">
                <Switch checked={profile ? profile.require_fullscreen : fullscreen} disabled={Boolean(profile)} onCheckedChange={setFullscreen} />
                Require full screen (leaving it hides the test and is recorded)
              </label>
            </FieldGroup>
          </CardContent>
        </Card>

        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={() => navigate('/admin/tests')}>
            Cancel
          </Button>
          <Button type="submit" disabled={generate.isPending || badWindow || (Boolean(profile) && problems.length > 0)}>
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
              <ShareTest
                test={{
                  id: created.id,
                  test_id: created.test_id,
                  candidate_name: created.candidate_name,
                  duration_minutes: created.duration_minutes,
                  title: created.title,
                  available_from: created.available_from,
                  expires_at: created.expires_at,
                  candidate_email: chosen?.email ?? null,
                  candidate_phone: chosen?.phone ?? null,
                }}
              />
              <dl className="grid grid-cols-2 gap-2 text-sm">
                {created.available_from && (
                  <div className="col-span-2">
                    <dt className="text-xs text-muted-foreground">Opens at</dt>
                    <dd className="font-medium">{formatDateTime(created.available_from)}</dd>
                  </div>
                )}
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
