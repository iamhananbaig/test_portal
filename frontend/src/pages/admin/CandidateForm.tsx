import { useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { Controller, useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { FileTextIcon, UploadSimpleIcon, XIcon } from '@phosphor-icons/react'

import { PageHeader } from '@/components/app/app-layout'
import { ErrorAlert, Loading } from '@/components/app/shared'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'
import { fieldErrors } from '@/lib/errors'
import { toast } from '@/lib/toast'
import { EMPLOYMENT_STATUSES, LEAVING_REASONS, type Person } from '@/lib/types'
import { formatCnic } from '@/lib/utils'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Card as SectionCard, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { usePeopleMeta } from '@/hooks/use-people-meta'
import api from '@/services/api'

const candidateSchema = z.object({
  name: z.string().trim().min(1, 'Enter the person’s name'),
  // Optional: hiring tests usually happen before a CNIC is collected.
  cnic: z.string().regex(/^\d{5}-\d{7}-\d$/, 'CNIC must be 13 digits: 35202-1234567-1').or(z.literal('')),
  email: z.string().email('Enter a valid email').or(z.literal('')),
  phone: z.string().max(20, 'Up to 20 characters'),
  employment_status: z.enum(['candidate', 'probation', 'confirmed', 'left']),
  left_on: z.string(),
  leaving_reason: z.string(),
  leaving_remarks: z.string().max(500),
  employee_id: z.string().max(50, 'Up to 50 characters'),
  employee_id_reason: z.string().max(255),
  department: z.string().max(255),
  designation: z.string().max(255),
  hired_on: z.string(),
  confirmed_on: z.string(),
})

type CandidateFormData = z.infer<typeof candidateSchema>


const MAX_CV_BYTES = 5 * 1024 * 1024

export default function CandidateForm() {
  const { id } = useParams()
  const isEdit = Boolean(id)
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [cvFile, setCvFile] = useState<File | null>(null)

  const candidate = useQuery({
    queryKey: ['candidate', id],
    enabled: isEdit,
    queryFn: async () => (await api.get<{ data: Person }>(`/candidates/${id}`)).data.data,
  })

  const {
    register,
    control,
    handleSubmit,
    reset,
    setError,
    formState: { errors },
  } = useForm<CandidateFormData>({
    resolver: zodResolver(candidateSchema),
    defaultValues: {
      name: '', cnic: '', email: '', phone: '', employment_status: 'candidate', employee_id: '', employee_id_reason: '',
      department: '', designation: '', hired_on: '', confirmed_on: '', left_on: '', leaving_reason: 'resigned', leaving_remarks: '',
    },
  })
  const meta = usePeopleMeta()
  const status = useWatch({ control, name: 'employment_status' })
  const employeeId = useWatch({ control, name: 'employee_id' })

  useEffect(() => {
    const c = candidate.data
    if (c)
      reset({
        name: c.name, cnic: c.cnic ?? '', email: c.email ?? '', phone: c.phone ?? '', employment_status: c.employment_status,
        employee_id: c.employee_id ?? '', employee_id_reason: '', department: c.department ?? '', designation: c.designation ?? '',
        hired_on: c.hired_on ?? '', confirmed_on: c.confirmed_on ?? '', left_on: c.left_on ?? '',
        leaving_reason: c.leaving_reason ?? 'resigned', leaving_remarks: c.leaving_remarks ?? '',
      })
  }, [candidate.data, reset])

  const employeeIdChanged = isEdit && (candidate.data?.employee_id ?? '') !== employeeId.trim()

  const save = useMutation({
    mutationFn: async (data: CandidateFormData) => {
      const payload = {
        name: data.name,
        cnic: data.cnic || null,
        email: data.email || null,
        phone: data.phone || null,
        employment_status: data.employment_status,
        employee_id: data.employee_id.trim() || null,
        employee_id_reason: data.employee_id_reason.trim() || null,
        department: data.department.trim() || null,
        designation: data.designation.trim() || null,
        hired_on: data.employment_status === 'candidate' ? null : data.hired_on || null,
        confirmed_on: data.employment_status === 'confirmed' || data.employment_status === 'left' ? data.confirmed_on || null : null,
        left_on: data.employment_status === 'left' ? data.left_on || null : null,
        leaving_reason: data.employment_status === 'left' ? data.leaving_reason : null,
        leaving_remarks: data.employment_status === 'left' ? data.leaving_remarks.trim() || null : null,
      }
      const response = isEdit
        ? await api.put<{ data: Person }>(`/candidates/${id}`, payload)
        : await api.post<{ data: Person }>('/candidates', payload)
      const savedId = response.data.data.id
      if (cvFile) {
        const formData = new FormData()
        formData.append('cv', cvFile)
        await api.post(`/candidates/${savedId}/cv`, formData, { headers: { 'Content-Type': 'multipart/form-data' } })
      }
      return savedId
    },
    onSuccess: (savedId) => {
      queryClient.invalidateQueries({ queryKey: ['candidates'] })
      queryClient.invalidateQueries({ queryKey: ['candidate', String(savedId)] })
      toast.success(isEdit ? 'Candidate saved' : 'Candidate added')
      navigate(`/admin/candidates/${savedId}`)
    },
    onError: (e) => {
      // Surface server validation (e.g. "CNIC has already been taken") on the matching field.
      Object.entries(fieldErrors(e)).forEach(([field, messages]) => {
        if (field in candidateSchema.shape) setError(field as keyof CandidateFormData, { message: messages[0] })
      })
    },
  })

  if (isEdit && candidate.isPending) return <Loading />

  const existingCv = candidate.data?.cv_path ?? null
  const hasServerFieldErrors = Object.keys(fieldErrors(save.error)).length > 0

  return (
    <>
      <PageHeader
        title={isEdit ? `Edit ${candidate.data?.name ?? 'person'}` : 'Add person'}
        description={isEdit ? undefined : 'A job candidate, or an existing employee taking appraisal tests. Only the name is required.'}
        back={isEdit ? { to: `/admin/candidates/${id}`, label: candidate.data?.name ?? 'Candidate' } : { to: '/admin/candidates', label: 'Candidates' }}
      />
      <ErrorAlert error={candidate.error ?? (hasServerFieldErrors ? null : save.error)} />

      <form onSubmit={(e) => handleSubmit((data) => save.mutate(data))(e)} className="grid max-w-2xl gap-4">
        <Card>
          <CardContent>
            <FieldGroup>
              <Field data-invalid={Boolean(errors.name)}>
                <FieldLabel htmlFor="name">Full name</FieldLabel>
                <Input id="name" autoFocus={!isEdit} aria-invalid={Boolean(errors.name)} {...register('name')} />
                {errors.name && <FieldError>{errors.name.message}</FieldError>}
              </Field>
              <Field data-invalid={Boolean(errors.cnic)}>
                <FieldLabel htmlFor="cnic">CNIC (optional)</FieldLabel>
                <Controller
                  control={control}
                  name="cnic"
                  render={({ field }) => (
                    <Input
                      id="cnic"
                      inputMode="numeric"
                      placeholder="35202-1234567-1"
                      className="font-mono sm:max-w-56"
                      aria-invalid={Boolean(errors.cnic)}
                      value={field.value}
                      onBlur={field.onBlur}
                      onChange={(e) => field.onChange(formatCnic(e.target.value))}
                    />
                  )}
                />
                {errors.cnic ? <FieldError>{errors.cnic.message}</FieldError> : <FieldDescription>Often collected only on joining. Dashes are added for you.</FieldDescription>}
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field data-invalid={Boolean(errors.email)}>
                  <FieldLabel htmlFor="email">Email (optional)</FieldLabel>
                  <Input id="email" type="email" aria-invalid={Boolean(errors.email)} {...register('email')} />
                  {errors.email && <FieldError>{errors.email.message}</FieldError>}
                </Field>
                <Field data-invalid={Boolean(errors.phone)}>
                  <FieldLabel htmlFor="phone">Phone (optional)</FieldLabel>
                  <Input id="phone" type="tel" placeholder="0300-1234567" aria-invalid={Boolean(errors.phone)} {...register('phone')} />
                  {errors.phone && <FieldError>{errors.phone.message}</FieldError>}
                </Field>
              </div>
              <Field>
                <FieldLabel>CV (optional)</FieldLabel>
                <div className="flex flex-wrap items-center gap-2">
                  {(cvFile || existingCv) && (
                    <span className="inline-flex items-center gap-1.5 rounded-md border bg-muted/40 px-2 py-1 text-sm">
                      <FileTextIcon className="size-4 text-muted-foreground" />
                      {cvFile ? cvFile.name : 'CV on file'}
                      {cvFile && (
                        <button type="button" aria-label="Remove selected file" className="text-muted-foreground hover:text-foreground" onClick={() => setCvFile(null)}>
                          <XIcon className="size-3.5" />
                        </button>
                      )}
                    </span>
                  )}
                  <Button type="button" variant="outline" size="sm" onClick={() => fileInputRef.current?.click()}>
                    <UploadSimpleIcon /> {existingCv || cvFile ? 'Replace' : 'Upload CV'}
                  </Button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".pdf,.doc,.docx"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0]
                      e.target.value = ''
                      if (!file) return
                      if (file.size > MAX_CV_BYTES) {
                        toast.error('File too large', 'CVs can be up to 5 MB.')
                        return
                      }
                      setCvFile(file)
                    }}
                  />
                </div>
                <FieldDescription>PDF or Word, up to 5 MB.</FieldDescription>
              </Field>
            </FieldGroup>
          </CardContent>
        </Card>

        <SectionCard>
          <CardHeader>
            <CardTitle>Employment</CardTitle>
            <CardDescription>Leave as Candidate for hiring tests. Appraisal reports include people once they have an employee ID.</CardDescription>
          </CardHeader>
          <CardContent>
            <FieldGroup>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field>
                  <FieldLabel htmlFor="employment_status">Status</FieldLabel>
                  <NativeSelect id="employment_status" className="w-full" {...register('employment_status')}>
                    {EMPLOYMENT_STATUSES.map((s) => (
                      <NativeSelectOption key={s.value} value={s.value}>
                        {s.label}
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>
                </Field>
                <Field data-invalid={Boolean(errors.employee_id)}>
                  <FieldLabel htmlFor="employee_id">Employee ID (optional)</FieldLabel>
                  <Input id="employee_id" className="font-mono" placeholder="e.g. EMP-1042" aria-invalid={Boolean(errors.employee_id)} {...register('employee_id')} />
                  {errors.employee_id && <FieldError>{errors.employee_id.message}</FieldError>}
                </Field>
              </div>
              {employeeIdChanged && (
                <Field>
                  <FieldLabel htmlFor="employee_id_reason">Reason for changing the employee ID</FieldLabel>
                  <Input id="employee_id_reason" placeholder="e.g. Permanent ID after probation" {...register('employee_id_reason')} />
                  <FieldDescription>
                    Kept in the ID history{candidate.data?.employee_id ? ` — the old ID ${candidate.data.employee_id} still finds this person` : ''}.
                  </FieldDescription>
                </Field>
              )}
              <div className="grid gap-4 sm:grid-cols-2">
                <Field>
                  <FieldLabel htmlFor="department">Department (optional)</FieldLabel>
                  <Input id="department" list="department-options" placeholder="e.g. Finance" {...register('department')} />
                  <datalist id="department-options">
                    {meta.data?.departments.map((d) => <option key={d} value={d} />)}
                  </datalist>
                </Field>
                <Field>
                  <FieldLabel htmlFor="designation">Designation (optional)</FieldLabel>
                  <Input id="designation" list="designation-options" placeholder="e.g. Audit Associate" {...register('designation')} />
                  <datalist id="designation-options">
                    {meta.data?.designations.map((d) => <option key={d} value={d} />)}
                  </datalist>
                </Field>
              </div>
              {status === 'candidate' && employeeId.trim() !== '' && (
                <p className="text-xs text-muted-foreground">Saving with an employee ID marks them as hired (on probation, joined today unless you set a date).</p>
              )}
              {status === 'left' && (
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field>
                    <FieldLabel htmlFor="left_on">Last working day</FieldLabel>
                    <Input id="left_on" type="date" required {...register('left_on')} />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="leaving_reason">Reason for leaving</FieldLabel>
                    <NativeSelect id="leaving_reason" className="w-full" {...register('leaving_reason')}>
                      {LEAVING_REASONS.map((r) => (
                        <NativeSelectOption key={r.value} value={r.value}>
                          {r.label}
                        </NativeSelectOption>
                      ))}
                    </NativeSelect>
                  </Field>
                  <Field className="sm:col-span-2">
                    <FieldLabel htmlFor="leaving_remarks">Remarks (optional)</FieldLabel>
                    <Input id="leaving_remarks" {...register('leaving_remarks')} />
                  </Field>
                </div>
              )}
              {status !== 'candidate' && (
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field>
                    <FieldLabel htmlFor="hired_on">Joined on</FieldLabel>
                    <Input id="hired_on" type="date" {...register('hired_on')} />
                  </Field>
                  {status === 'confirmed' && (
                    <Field>
                      <FieldLabel htmlFor="confirmed_on">Confirmed on</FieldLabel>
                      <Input id="confirmed_on" type="date" {...register('confirmed_on')} />
                    </Field>
                  )}
                </div>
              )}
            </FieldGroup>
          </CardContent>
        </SectionCard>

        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={() => navigate(isEdit ? `/admin/candidates/${id}` : '/admin/candidates')}>
            Cancel
          </Button>
          <Button type="submit" disabled={save.isPending}>
            {save.isPending && <Spinner />} {isEdit ? 'Save changes' : 'Add person'}
          </Button>
        </div>
      </form>
    </>
  )
}
