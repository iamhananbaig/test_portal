import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ImageIcon, UploadSimpleIcon, XIcon } from '@phosphor-icons/react'

import { PageHeader } from '@/components/app/app-layout'
import { ErrorAlert, Loading } from '@/components/app/shared'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Spinner } from '@/components/ui/spinner'
import { Textarea } from '@/components/ui/textarea'
import { useCategories } from '@/hooks/use-categories'
import { errorMessage } from '@/lib/errors'
import { toast } from '@/lib/toast'
import { cn } from '@/lib/utils'
import { questionSchema } from '@/lib/validations'
import api from '@/services/api'

interface Option {
  id?: number
  label: string
  text: string
  is_correct: boolean
  image_path?: string | null
}

interface QuestionFormData {
  category_id: string
  type: string
  text: string
  marks: string
  options?: Option[]
}

interface QuestionResponse {
  data: {
    category_id: number
    type: 'mcq' | 'descriptive'
    text: string
    marks: number
    image_path: string | null
    options: Option[]
  }
}

const LABELS = ['A', 'B', 'C', 'D'] as const
const blankOptions = (): Option[] => LABELS.map((label) => ({ label, text: '', is_correct: false }))

export default function QuestionForm() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { id } = useParams()
  const isEditing = Boolean(id)
  const categories = useCategories()

  const [options, setOptions] = useState<Option[]>(blankOptions)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<unknown>(null)
  const [questionImagePath, setQuestionImagePath] = useState<string | null>(null)
  const [pendingQuestionImage, setPendingQuestionImage] = useState<File | null>(null)
  const [pendingOptionImages, setPendingOptionImages] = useState<(File | null)[]>([null, null, null, null])
  const questionImageRef = useRef<HTMLInputElement>(null)
  const addAnotherRef = useRef(false)

  const {
    register,
    handleSubmit,
    control,
    setValue,
    reset,
    formState: { errors },
  } = useForm<QuestionFormData>({
    resolver: zodResolver(questionSchema) as never,
    defaultValues: { category_id: '', type: 'mcq', text: '', marks: '1', options: blankOptions() },
  })

  const type = useWatch({ control, name: 'type' })

  // The form's options mirror the option editor while the question is an MCQ (so switching to
  // Descriptive and back keeps them), and are empty for descriptive questions.
  useEffect(() => {
    setValue('options', type === 'mcq' ? options : [], { shouldValidate: Boolean(errors.options) })
  }, [type, options, setValue, errors.options])

  const question = useQuery({
    queryKey: ['question', id],
    enabled: isEditing,
    queryFn: async () => (await api.get<QuestionResponse>(`/questions/${id}`)).data.data,
  })

  // Load the question into the form once it arrives.
  const loadedRef = useRef(false)
  useEffect(() => {
    const q = question.data
    if (!q || loadedRef.current) return
    loadedRef.current = true
    const loadedOptions = q.options?.length ? q.options : blankOptions()
    reset({ category_id: String(q.category_id), type: q.type, text: q.text, marks: String(q.marks), options: loadedOptions })
    setOptions(loadedOptions)
    setQuestionImagePath(q.image_path)
  }, [question.data, reset])

  const questionImagePreview = useMemo(
    () => (pendingQuestionImage ? URL.createObjectURL(pendingQuestionImage) : questionImagePath ? `/storage/${questionImagePath}` : null),
    [pendingQuestionImage, questionImagePath],
  )
  const optionImagePreviews = useMemo(
    () =>
      pendingOptionImages.map((file, i) =>
        file ? URL.createObjectURL(file) : options[i]?.image_path ? `/storage/${options[i].image_path}` : null,
      ),
    [pendingOptionImages, options],
  )
  useEffect(() => {
    const blobs = [questionImagePreview, ...optionImagePreviews].filter((u): u is string => !!u?.startsWith('blob:'))
    return () => blobs.forEach((u) => URL.revokeObjectURL(u))
  }, [questionImagePreview, optionImagePreviews])

  const updateOption = (index: number, patch: Partial<Option>) =>
    setOptions((prev) => prev.map((opt, i) => (i === index ? { ...opt, ...patch } : opt)))

  const setCorrect = (index: number) =>
    setOptions((prev) => prev.map((opt, i) => ({ ...opt, is_correct: i === index })))

  const removeQuestionImage = useCallback(async () => {
    if (pendingQuestionImage) {
      setPendingQuestionImage(null)
      return
    }
    if (!id) return
    try {
      await api.delete(`/questions/${id}/image`)
      setQuestionImagePath(null)
      toast.success('Image removed')
    } catch (e) {
      toast.error(errorMessage(e))
    }
  }, [id, pendingQuestionImage])

  const removeOptionImage = async (index: number) => {
    if (pendingOptionImages[index]) {
      setPendingOptionImages((prev) => prev.map((f, i) => (i === index ? null : f)))
      return
    }
    const optionId = options[index]?.id
    if (!id || !optionId) return
    try {
      await api.delete(`/questions/${id}/options/${optionId}/image`)
      updateOption(index, { image_path: null })
      toast.success('Image removed')
    } catch (e) {
      toast.error(errorMessage(e))
    }
  }

  const onSubmit = async (data: QuestionFormData) => {
    setSaveError(null)
    setSaving(true)
    try {
      const formData = new FormData()
      formData.append('category_id', data.category_id)
      formData.append('type', data.type)
      formData.append('text', data.text)
      formData.append('marks', data.marks)
      if (pendingQuestionImage) formData.append('question_image', pendingQuestionImage)

      if (data.type === 'mcq') {
        options.forEach((opt, i) => {
          formData.append(`options[${i}][label]`, opt.label)
          formData.append(`options[${i}][text]`, opt.text)
          formData.append(`options[${i}][is_correct]`, opt.is_correct ? '1' : '0')
          const file = pendingOptionImages[i]
          if (file) formData.append(`options[${i}][image]`, file)
          else if (isEditing && opt.image_path) formData.append(`options[${i}][image_path]`, opt.image_path)
        })
      }

      if (isEditing) formData.append('_method', 'PUT')
      await api.post(isEditing ? `/questions/${id}` : '/questions', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      })
      queryClient.invalidateQueries({ queryKey: ['questions'] })
      queryClient.invalidateQueries({ queryKey: ['categories'] })
      toast.success(isEditing ? 'Question saved' : 'Question added')

      if (!isEditing && addAnotherRef.current) {
        // Keep category, type and marks: the next question is usually from the same set.
        reset({ ...data, text: '', options: blankOptions() })
        setOptions(blankOptions())
        setPendingQuestionImage(null)
        setPendingOptionImages([null, null, null, null])
        window.scrollTo({ top: 0, behavior: 'smooth' })
      } else {
        navigate('/admin/questions')
      }
    } catch (err) {
      setSaveError(err)
    } finally {
      setSaving(false)
      addAnotherRef.current = false
    }
  }

  if (isEditing && question.isPending) return <Loading />

  const optionsError = (errors.options as { message?: string } | undefined)?.message

  return (
    <>
      <PageHeader
        title={isEditing ? 'Edit question' : 'Add question'}
        description={
          isEditing
            ? 'Changes apply to tests generated from now on. Tests already issued keep the version they were given.'
            : 'Add a question to the bank. Tests pick active questions from its category at random.'
        }
        back={{ to: '/admin/questions', label: 'Questions' }}
      />

      <ErrorAlert error={question.error ?? saveError} />

      <form onSubmit={(e) => handleSubmit(onSubmit)(e)} className="grid max-w-4xl gap-4">
        <Card>
          <CardContent>
            <FieldGroup>
              <div className="grid gap-4 sm:grid-cols-3">
                <Field data-invalid={Boolean(errors.category_id)}>
                  <FieldLabel htmlFor="category">Category</FieldLabel>
                  <NativeSelect id="category" className="w-full" aria-invalid={Boolean(errors.category_id)} {...register('category_id')}>
                    <NativeSelectOption value="">Select a category…</NativeSelectOption>
                    {(categories.data ?? []).map((c) => (
                      <NativeSelectOption key={c.id} value={String(c.id)}>
                        {c.name}
                        {c.is_active ? '' : ' (inactive)'}
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>
                  {errors.category_id && <FieldError>{errors.category_id.message}</FieldError>}
                </Field>
                <Field>
                  <FieldLabel htmlFor="type">Type</FieldLabel>
                  <NativeSelect id="type" className="w-full" {...register('type')}>
                    <NativeSelectOption value="mcq">MCQ — graded automatically</NativeSelectOption>
                    <NativeSelectOption value="descriptive">Descriptive — marked by hand</NativeSelectOption>
                  </NativeSelect>
                </Field>
                <Field data-invalid={Boolean(errors.marks)}>
                  <FieldLabel htmlFor="marks">Marks</FieldLabel>
                  <Input id="marks" type="number" min="0.5" step="0.5" aria-invalid={Boolean(errors.marks)} {...register('marks')} />
                  {errors.marks && <FieldError>{errors.marks.message}</FieldError>}
                </Field>
              </div>

              <Field data-invalid={Boolean(errors.text)}>
                <FieldLabel htmlFor="text">Question</FieldLabel>
                <Textarea id="text" rows={4} placeholder="Type the question…" aria-invalid={Boolean(errors.text)} {...register('text')} />
                {errors.text && <FieldError>{errors.text.message}</FieldError>}
              </Field>

              <Field>
                <FieldLabel>Image (optional)</FieldLabel>
                {questionImagePreview ? (
                  <div className="relative w-fit">
                    <img src={questionImagePreview} alt="Question" className="max-h-40 rounded-md border" />
                    <Button
                      type="button"
                      variant="outline"
                      size="icon-xs"
                      className="absolute -top-2 -right-2 rounded-full bg-background"
                      aria-label="Remove image"
                      onClick={removeQuestionImage}
                    >
                      <XIcon />
                    </Button>
                  </div>
                ) : (
                  <div>
                    <input
                      ref={questionImageRef}
                      type="file"
                      accept="image/jpeg,image/png"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0]
                        if (file) setPendingQuestionImage(file)
                        e.target.value = ''
                      }}
                    />
                    <Button type="button" variant="outline" size="sm" onClick={() => questionImageRef.current?.click()}>
                      <UploadSimpleIcon /> Upload image
                    </Button>
                  </div>
                )}
                <FieldDescription>JPG or PNG, up to 5 MB. Shown above the question.</FieldDescription>
              </Field>
            </FieldGroup>
          </CardContent>
        </Card>

        {type === 'mcq' && (
          <Card>
            <CardHeader>
              <CardTitle>Answer options</CardTitle>
              <CardDescription>Fill all four options and pick the correct one.</CardDescription>
            </CardHeader>
            <CardContent>
              <div role="radiogroup" aria-label="Correct option" className="grid gap-2">
                {options.map((opt, i) => (
                  <div
                    key={opt.label}
                    className={cn(
                      'flex items-center gap-2 rounded-md border p-2 transition-colors',
                      opt.is_correct && 'border-emerald-500/50 bg-emerald-500/5',
                    )}
                  >
                    <label className="flex shrink-0 cursor-pointer items-center gap-2" title="Mark as the correct answer">
                      <input
                        type="radio"
                        name="correct_option"
                        checked={opt.is_correct}
                        onChange={() => setCorrect(i)}
                        className="size-4 accent-primary"
                      />
                      <span className="w-4 text-sm font-medium text-muted-foreground">{opt.label}</span>
                    </label>
                    <Input
                      value={opt.text}
                      onChange={(e) => updateOption(i, { text: e.target.value })}
                      placeholder={`Option ${opt.label}`}
                      aria-label={`Option ${opt.label}`}
                      className="flex-1"
                    />
                    {opt.is_correct && (
                      <span className="hidden text-xs font-medium text-emerald-700 sm:inline dark:text-emerald-400">Correct</span>
                    )}
                    {optionImagePreviews[i] ? (
                      <div className="relative shrink-0">
                        <img src={optionImagePreviews[i]!} alt={`Option ${opt.label}`} className="size-8 rounded border object-cover" />
                        <button
                          type="button"
                          onClick={() => removeOptionImage(i)}
                          className="absolute -top-1.5 -right-1.5 rounded-full border bg-background p-0.5 text-muted-foreground hover:text-foreground"
                          aria-label={`Remove image from option ${opt.label}`}
                        >
                          <XIcon className="size-2.5" />
                        </button>
                      </div>
                    ) : (
                      <label
                        className="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
                        title={`Add an image to option ${opt.label}`}
                      >
                        <ImageIcon className="size-4" />
                        <input
                          type="file"
                          accept="image/jpeg,image/png"
                          className="hidden"
                          onChange={(e) => {
                            const file = e.target.files?.[0]
                            if (file) {
                              setPendingOptionImages((prev) => prev.map((f, j) => (j === i ? file : f)))
                              updateOption(i, { image_path: null })
                            }
                            e.target.value = ''
                          }}
                        />
                      </label>
                    )}
                  </div>
                ))}
              </div>
              {optionsError && <FieldError className="mt-2">{optionsError}</FieldError>}
            </CardContent>
          </Card>
        )}

        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="outline" onClick={() => navigate('/admin/questions')}>
            Cancel
          </Button>
          {!isEditing && (
            <Button type="submit" variant="secondary" disabled={saving} onClick={() => (addAnotherRef.current = true)}>
              Save and add another
            </Button>
          )}
          <Button type="submit" disabled={saving}>
            {saving && <Spinner />} {isEditing ? 'Save changes' : 'Save question'}
          </Button>
        </div>
      </form>
    </>
  )
}
