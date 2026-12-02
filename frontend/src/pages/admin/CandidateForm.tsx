import { useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { Controller, useForm } from 'react-hook-form'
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
import { formatCnic } from '@/lib/utils'
import api from '@/services/api'

const candidateSchema = z.object({
  name: z.string().trim().min(1, 'Enter the candidate’s name'),
  cnic: z.string().regex(/^\d{5}-\d{7}-\d$/, 'CNIC must be 13 digits: 35202-1234567-1'),
  email: z.string().email('Enter a valid email').or(z.literal('')),
  phone: z.string().max(20, 'Up to 20 characters'),
})

type CandidateFormData = z.infer<typeof candidateSchema>

interface CandidateRecord {
  id: number
  name: string
  cnic: string
  email: string | null
  phone: string | null
  cv_path: string | null
}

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
    queryFn: async () => (await api.get<{ data: CandidateRecord }>(`/candidates/${id}`)).data.data,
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
    defaultValues: { name: '', cnic: '', email: '', phone: '' },
  })

  useEffect(() => {
    const c = candidate.data
    if (c) reset({ name: c.name, cnic: c.cnic, email: c.email ?? '', phone: c.phone ?? '' })
  }, [candidate.data, reset])

  const save = useMutation({
    mutationFn: async (data: CandidateFormData) => {
      const payload = { name: data.name, cnic: data.cnic, email: data.email || null, phone: data.phone || null }
      const response = isEdit
        ? await api.put<{ data: CandidateRecord }>(`/candidates/${id}`, payload)
        : await api.post<{ data: CandidateRecord }>('/candidates', payload)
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
        title={isEdit ? `Edit ${candidate.data?.name ?? 'candidate'}` : 'Add candidate'}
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
                <FieldLabel htmlFor="cnic">CNIC</FieldLabel>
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
                {errors.cnic ? <FieldError>{errors.cnic.message}</FieldError> : <FieldDescription>Dashes are added for you.</FieldDescription>}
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

        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={() => navigate(isEdit ? `/admin/candidates/${id}` : '/admin/candidates')}>
            Cancel
          </Button>
          <Button type="submit" disabled={save.isPending}>
            {save.isPending && <Spinner />} {isEdit ? 'Save changes' : 'Add candidate'}
          </Button>
        </div>
      </form>
    </>
  )
}
