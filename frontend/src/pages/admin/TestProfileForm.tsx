import { useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { PageHeader } from '@/components/app/app-layout'
import { CategoryRowsEditor } from '@/components/app/category-rows'
import { ErrorAlert, Loading } from '@/components/app/shared'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Switch } from '@/components/ui/switch'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'
import { useCategories } from '@/hooks/use-categories'
import { categoryRowProblems, type CategoryRow } from '@/lib/category-rows'
import { fieldErrors } from '@/lib/errors'
import type { TestProfile } from '@/lib/types'
import { toast } from '@/lib/toast'
import api from '@/services/api'

export default function TestProfileForm() {
  const { id } = useParams()
  const isEdit = Boolean(id)
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const categories = useCategories()

  const [name, setName] = useState('')
  const [duration, setDuration] = useState('30')
  const [startWindow, setStartWindow] = useState('24')
  const [passPercent, setPassPercent] = useState('')
  const [shuffle, setShuffle] = useState(true)
  const [fullscreen, setFullscreen] = useState(false)
  const [rows, setRows] = useState<CategoryRow[]>([{ category_id: '', count: '' }])
  const [showProblems, setShowProblems] = useState(false)

  const profile = useQuery({
    queryKey: ['test-profile', id],
    enabled: isEdit,
    queryFn: async () => (await api.get<{ data: TestProfile }>(`/test-profiles/${id}`)).data.data,
  })

  const loadedRef = useRef(false)
  useEffect(() => {
    const p = profile.data
    if (!p || loadedRef.current) return
    loadedRef.current = true
    setName(p.name)
    setDuration(String(p.duration_minutes))
    setStartWindow(String(p.start_window_hours ?? 24))
    setPassPercent(p.pass_percent !== null && p.pass_percent !== undefined ? String(p.pass_percent) : '')
    setShuffle(p.shuffle_options ?? true)
    setFullscreen(p.require_fullscreen ?? false)
    setRows(p.categories.map((c) => ({ category_id: String(c.category_id), count: String(c.question_count) })))
  }, [profile.data])

  const save = useMutation({
    mutationFn: () => {
      const payload = {
        name: name.trim(),
        duration_minutes: Number(duration),
        start_window_hours: Number(startWindow) || 24,
        pass_percent: passPercent === '' ? null : Number(passPercent),
        shuffle_options: shuffle,
        require_fullscreen: fullscreen,
        categories: rows.map((r) => ({ category_id: Number(r.category_id), question_count: Number(r.count) })),
      }
      return isEdit ? api.put(`/test-profiles/${id}`, payload) : api.post('/test-profiles', payload)
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['test-profiles'] })
      toast.success(isEdit ? 'Profile saved' : 'Profile created')
      navigate('/admin/profiles')
    },
  })

  if (isEdit && profile.isPending) return <Loading />

  const problems = categoryRowProblems(rows, categories.data ?? [])
  const errors = fieldErrors(save.error)
  const durationInvalid = !(Number(duration) >= 1)

  return (
    <>
      <PageHeader
        title={isEdit ? 'Edit profile' : 'New profile'}
        description="A template for tests: questions drawn from each category, and the time allowed."
        back={{ to: '/admin/profiles', label: 'Test profiles' }}
      />
      <ErrorAlert error={profile.error ?? (save.error && !Object.keys(errors).length ? save.error : null)} />

      <form
        className="grid max-w-2xl gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          setShowProblems(true)
          if (!problems.length && !durationInvalid && name.trim()) save.mutate()
        }}
      >
        <Card>
          <CardContent>
            <FieldGroup>
              <div className="grid gap-4 sm:grid-cols-[1fr_10rem]">
                <Field data-invalid={Boolean(errors.name)}>
                  <FieldLabel htmlFor="name">Name</FieldLabel>
                  <Input id="name" required maxLength={255} placeholder="e.g. Audit associate" value={name} onChange={(e) => setName(e.target.value)} aria-invalid={Boolean(errors.name)} />
                  {errors.name && <FieldError>{errors.name[0]}</FieldError>}
                </Field>
                <Field data-invalid={showProblems && durationInvalid}>
                  <FieldLabel htmlFor="duration">Duration (minutes)</FieldLabel>
                  <Input id="duration" type="number" min={1} step={1} required value={duration} onChange={(e) => setDuration(e.target.value)} />
                </Field>
              </div>
            </FieldGroup>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Rules</CardTitle>
            <CardDescription>Applied to every test created from this profile.</CardDescription>
          </CardHeader>
          <CardContent>
            <FieldGroup>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field>
                  <FieldLabel htmlFor="start-window">Must be started within (hours)</FieldLabel>
                  <Input id="start-window" type="number" min={1} max={2160} step={1} value={startWindow} onChange={(e) => setStartWindow(e.target.value)} />
                  <FieldDescription>From when the test is created. 24 = a day, 168 = a week. Can be extended per test.</FieldDescription>
                </Field>
                <Field>
                  <FieldLabel htmlFor="pass-percent">Pass mark % (optional)</FieldLabel>
                  <Input id="pass-percent" type="number" min={0} max={100} step={1} placeholder="e.g. 60" value={passPercent} onChange={(e) => setPassPercent(e.target.value)} />
                  <FieldDescription>Results and reports show Pass / Fail against this.</FieldDescription>
                </Field>
              </div>
              <label className="flex items-start gap-3 text-sm">
                <Switch checked={shuffle} onCheckedChange={setShuffle} className="mt-0.5" />
                <span>
                  <span className="font-medium">Shuffle answer options</span>
                  <span className="block text-xs text-muted-foreground">Each candidate sees options in a different order, so answers can't be shared as letters.</span>
                </span>
              </label>
              <label className="flex items-start gap-3 text-sm">
                <Switch checked={fullscreen} onCheckedChange={setFullscreen} className="mt-0.5" />
                <span>
                  <span className="font-medium">Require full screen</span>
                  <span className="block text-xs text-muted-foreground">The test only shows in full-screen; leaving it hides the questions until they return, and is recorded.</span>
                </span>
              </label>
            </FieldGroup>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Questions</CardTitle>
            <CardDescription>Each test gets this many active questions from each category, picked at random.</CardDescription>
          </CardHeader>
          <CardContent>
            <CategoryRowsEditor rows={rows} onChange={setRows} categories={categories.data ?? []} />
            {showProblems && problems.length > 0 && (
              <ul className="mt-3 list-disc space-y-0.5 pl-5 text-xs text-destructive">
                {problems.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={() => navigate('/admin/profiles')}>
            Cancel
          </Button>
          <Button type="submit" disabled={save.isPending}>
            {save.isPending && <Spinner />} {isEdit ? 'Save changes' : 'Create profile'}
          </Button>
        </div>
      </form>
    </>
  )
}
