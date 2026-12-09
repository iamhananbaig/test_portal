import { useRef, useState } from 'react'
import { Link } from 'react-router'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ArrowRightIcon, CheckCircleIcon, DownloadSimpleIcon, FileXlsIcon, InfoIcon, WarningCircleIcon, WarningIcon, XIcon } from '@phosphor-icons/react'

import { PageHeader } from '@/components/app/app-layout'
import { ErrorAlert, Stat } from '@/components/app/shared'
import { tones } from '@/components/app/tones'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Spinner } from '@/components/ui/spinner'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { errorMessage } from '@/lib/errors'
import { toast } from '@/lib/toast'
import { EMPLOYMENT_STATUSES } from '@/lib/types'
import { cn } from '@/lib/utils'
import api from '@/services/api'

type Field = 'name' | 'cnic' | 'employee_id' | 'department' | 'designation' | 'employment_status' | 'email' | 'phone'

interface PreviewRow {
  row: number
  person_id: number | null
  is_new: boolean
  name: string | null
  changes: Partial<Record<Field, { from: string | null; to: string | null }>>
  values: Partial<Record<Field, string | null>>
  errors: string[]
  warnings: string[]
}

interface Preview {
  rows: PreviewRow[]
  matched: number
  new: number
  changed: number
  errors: number
  new_lookups: { department: string[]; designation: string[] }
}

const FIELD_LABELS: Record<Field, string> = {
  name: 'Name',
  email: 'Email',
  phone: 'Phone',
  employee_id: 'Employee ID',
  designation: 'Designation',
  department: 'Department',
  cnic: 'CNIC',
  employment_status: 'Status',
}

export default function BulkPeopleUpdate() {
  const queryClient = useQueryClient()
  const fileRef = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File | null>(null)
  const [templateStatus, setTemplateStatus] = useState('')
  const [changesOnly, setChangesOnly] = useState(true)
  const [addMissingLists, setAddMissingLists] = useState(false)

  const template = useMutation({
    mutationFn: async (blank: boolean) => {
      const response = await api.get<Blob>('/candidates/bulk-update/template', {
        params: blank ? { blank: 1 } : { employment_status: templateStatus || undefined },
        responseType: 'blob',
      })
      const url = URL.createObjectURL(response.data)
      const link = document.createElement('a')
      link.href = url
      link.download = blank ? 'people-bulk-add.xlsx' : 'people-bulk-update.xlsx'
      link.click()
      URL.revokeObjectURL(url)
    },
    onError: (e) => toast.error(errorMessage(e)),
  })

  const preview = useMutation({
    mutationFn: async ({ f, addLists }: { f: File; addLists: boolean }) => {
      const form = new FormData()
      form.append('file', f)
      form.append('add_missing_lists', addLists ? '1' : '0')
      return (await api.post<Preview>('/candidates/bulk-update/preview', form, { headers: { 'Content-Type': 'multipart/form-data' } })).data
    },
  })

  const apply = useMutation({
    mutationFn: async (rows: PreviewRow[]) =>
      (await api.post<{ applied: number; created: number; skipped: number }>('/candidates/bulk-update/apply', { rows, add_missing_lists: addMissingLists })).data,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['lookups'] })
      queryClient.invalidateQueries({ queryKey: ['candidates'] })
      queryClient.invalidateQueries({ queryKey: ['candidate'] })
      queryClient.invalidateQueries({ queryKey: ['report'] })
    },
  })

  const pick = (f: File) => {
    if (!/\.(xlsx|csv)$/i.test(f.name)) {
      toast.error('Unsupported file', 'Upload the .xlsx template (or a .csv with the same columns).')
      return
    }
    setFile(f)
    apply.reset()
    preview.mutate({ f, addLists: addMissingLists })
  }

  const toggleAddLists = (on: boolean) => {
    setAddMissingLists(on)
    if (file) preview.mutate({ f: file, addLists: on })
  }

  const reset = () => {
    setFile(null)
    preview.reset()
    apply.reset()
    if (fileRef.current) fileRef.current.value = ''
  }

  const data = preview.data
  const applicable = data?.rows.filter((r) => !r.errors.length && Object.keys(r.changes).length) ?? []
  const shown = data ? (changesOnly ? data.rows.filter((r) => r.errors.length || r.warnings.length || Object.keys(r.changes).length) : data.rows) : []
  const toAdd = applicable.filter((r) => r.is_new).length
  const toUpdate = applicable.length - toAdd
  const newLists = data ? [...data.new_lookups.department.map((n) => `${n} (department)`), ...data.new_lookups.designation.map((n) => `${n} (designation)`)] : []
  const applyLabel = [toAdd && `Add ${toAdd}`, toUpdate && `Update ${toUpdate}`].filter(Boolean).join(' & ') || 'Apply'

  return (
    <>
      <PageHeader
        title="Bulk add / update people"
        description="Add many people at once, or update employee IDs, designations, departments, CNICs and status from a spreadsheet. Employee ID changes are kept in each person's ID history."
        back={{ to: '/admin/candidates', label: 'People' }}
      />

      {apply.data ? (
        <Card className="max-w-2xl">
          <CardContent className="space-y-4">
            <div className="flex items-start gap-3">
              <CheckCircleIcon className="mt-0.5 size-6 shrink-0 text-emerald-600 dark:text-emerald-400" weight="fill" />
              <div>
                <h2 className="font-semibold">
                  {[
                    apply.data.created && `${apply.data.created} ${apply.data.created === 1 ? 'person' : 'people'} added`,
                    apply.data.applied && `${apply.data.applied} ${apply.data.applied === 1 ? 'person' : 'people'} updated`,
                  ]
                    .filter(Boolean)
                    .join(', ') || 'Nothing changed'}
                </h2>
                {apply.data.skipped > 0 && (
                  <p className="text-sm text-muted-foreground">{apply.data.skipped} row(s) with problems were skipped — fix them and upload again.</p>
                )}
              </div>
            </div>
            <div className="flex gap-2">
              <Button variant="outline" onClick={reset}>
                Upload another file
              </Button>
              <Button nativeButton={false} render={<Link to="/admin/candidates" />}>
                Go to people <ArrowRightIcon data-icon="inline-end" />
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : !file ? (
        <div className="grid max-w-3xl gap-4">
          <Card>
            <CardContent className="grid gap-3">
              <div className="text-sm font-semibold">1. Download the template</div>
              <p className="text-sm text-muted-foreground">
                <span className="font-medium text-foreground">To update people:</span> the full template lists everyone with their current details. Edit
                the columns you need — keep the Person # column, it's how rows are matched. Delete rows you don't want to change.
              </p>
              <p className="text-sm text-muted-foreground">
                <span className="font-medium text-foreground">To add people:</span> use the blank template (or add rows to the full one) and leave
                Person # empty. Only Name is required. A row whose Employee ID or CNIC already belongs to someone updates that person instead.
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <NativeSelect aria-label="Who to include" value={templateStatus} onChange={(e) => setTemplateStatus(e.target.value)}>
                  <NativeSelectOption value="">Everyone</NativeSelectOption>
                  {EMPLOYMENT_STATUSES.map((s) => (
                    <NativeSelectOption key={s.value} value={s.value}>
                      {s.plural} only
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
                <Button variant="outline" disabled={template.isPending} onClick={() => template.mutate(false)}>
                  {template.isPending && !template.variables ? <Spinner /> : <DownloadSimpleIcon />} Full template
                </Button>
                <Button variant="outline" disabled={template.isPending} onClick={() => template.mutate(true)}>
                  {template.isPending && template.variables ? <Spinner /> : <DownloadSimpleIcon />} Blank template (add people)
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">Status values: candidate, probation, confirmed, left. Giving a candidate an employee ID marks them as hired automatically.</p>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="grid gap-3">
              <div className="text-sm font-semibold">2. Upload it and review</div>
              <label className="flex items-center gap-2 text-sm">
                <Checkbox checked={addMissingLists} onCheckedChange={(on) => setAddMissingLists(on === true)} />
                Add missing departments and designations to the lists
              </label>
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault()
                  const f = e.dataTransfer.files[0]
                  if (f) pick(f)
                }}
                className="flex w-full flex-col items-center justify-center rounded-lg border-2 border-dashed p-8 text-center transition-colors hover:border-primary/50 hover:bg-muted/40"
              >
                <FileXlsIcon className="mb-2 size-8 text-muted-foreground" />
                <span className="text-sm font-medium">Drop the edited file here, or click to choose it</span>
                <span className="mt-1 text-xs text-muted-foreground">Nothing changes until you confirm on the next step.</span>
              </button>
              <input
                ref={fileRef}
                type="file"
                accept=".xlsx,.csv"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0]
                  if (f) pick(f)
                }}
              />
            </CardContent>
          </Card>
        </div>
      ) : (
        <>
          <div className="mb-4 flex flex-wrap items-center gap-2 rounded-md border bg-muted/40 px-3 py-2 text-sm">
            <FileXlsIcon className="size-4 text-muted-foreground" />
            <span className="font-medium">{file.name}</span>
            {preview.isPending && (
              <span className="flex items-center gap-1.5 text-muted-foreground">
                <Spinner /> Checking rows…
              </span>
            )}
            <Button variant="ghost" size="icon-sm" className="ml-auto" aria-label="Choose a different file" onClick={reset}>
              <XIcon />
            </Button>
          </div>

          <ErrorAlert error={preview.error ?? apply.error} />

          {data && (
            <>
              <div className="mb-4 grid grid-cols-2 gap-3 sm:max-w-2xl sm:grid-cols-4">
                <Stat label="Rows matched" value={data.matched} />
                <Stat label="Will be added" value={data.new} />
                <Stat label="Will be updated" value={data.changed} />
                <Stat label="With problems" value={data.errors} tone={data.errors ? 'danger' : undefined} />
              </div>

              {newLists.length > 0 && (
                <div className="mb-4 flex items-start gap-2 rounded-md border px-3 py-2 text-sm">
                  <InfoIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                  <span>
                    These will be added to the lists: <span className="font-medium">{newLists.join(', ')}</span>
                  </span>
                </div>
              )}

              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-4">
                  <label className="flex items-center gap-2 text-sm">
                    <Checkbox checked={changesOnly} onCheckedChange={(on) => setChangesOnly(on === true)} />
                    Only rows with changes or problems
                  </label>
                  <label className="flex items-center gap-2 text-sm">
                    <Checkbox checked={addMissingLists} disabled={preview.isPending} onCheckedChange={(on) => toggleAddLists(on === true)} />
                    Add missing departments and designations
                  </label>
                </div>
                <div className="flex gap-2">
                  <Button variant="outline" onClick={reset}>
                    Cancel
                  </Button>
                  <Button disabled={!applicable.length || apply.isPending} onClick={() => apply.mutate(applicable)}>
                    {apply.isPending && <Spinner />} {applyLabel}
                  </Button>
                </div>
              </div>

              <div className="max-h-[60vh] overflow-auto rounded-lg border">
                <Table sticky>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-10">Row</TableHead>
                      <TableHead>Person</TableHead>
                      <TableHead>Changes</TableHead>
                      <TableHead>Check</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {shown.length === 0 && (
                      <TableRow>
                        <TableCell colSpan={4} className="py-8 text-center text-muted-foreground">
                          No changes found in this file.
                        </TableCell>
                      </TableRow>
                    )}
                    {shown.map((r) => {
                      const bad = r.errors.length > 0
                      const changes = Object.entries(r.changes) as [Field, { from: string | null; to: string | null }][]
                      return (
                        <TableRow key={r.row} className={cn(bad && 'bg-destructive/5')}>
                          <TableCell className="text-muted-foreground tabular-nums">{r.row}</TableCell>
                          <TableCell>
                            {r.is_new && <span className={cn('mr-1.5 inline-flex h-5 items-center rounded px-1.5 text-[0.7rem] font-semibold', tones.blue)}>New</span>}
                            {r.person_id ? (
                              <Link to={`/admin/candidates/${r.person_id}`} className="font-medium hover:underline">
                                {r.name}
                              </Link>
                            ) : (
                              <span className="text-muted-foreground">{r.name || 'Unknown'}</span>
                            )}
                          </TableCell>
                          <TableCell className="whitespace-normal">
                            {changes.length ? (
                              <ul className="grid gap-0.5 text-xs">
                                {changes
                                  .filter(([field]) => !(r.is_new && field === 'name'))
                                  .map(([field, c]) => (
                                    <li key={field}>
                                      <span className="text-muted-foreground">{FIELD_LABELS[field]}:</span>{' '}
                                      {!r.is_new && (
                                        <>
                                          <span className="line-through opacity-60">{c.from || '—'}</span> →{' '}
                                        </>
                                      )}
                                      <span className="font-medium">{c.to || '(cleared)'}</span>
                                    </li>
                                  ))}
                              </ul>
                            ) : (
                              <span className="text-xs text-muted-foreground">No change</span>
                            )}
                          </TableCell>
                          <TableCell>
                            {bad ? (
                              <span className="flex items-start gap-1 text-destructive">
                                <WarningCircleIcon className="mt-0.5 size-3.5 shrink-0" />
                                <span className="text-xs whitespace-normal">{r.errors.join(' ')}</span>
                              </span>
                            ) : changes.length ? (
                              <span className="grid gap-1">
                                <span className="flex items-center gap-1 text-xs text-emerald-700 dark:text-emerald-400">
                                  <CheckCircleIcon className="size-3.5" /> {r.is_new ? 'Will be added' : 'Ready'}
                                </span>
                                {r.warnings.map((w) => (
                                  <span key={w} className="flex items-start gap-1 text-amber-700 dark:text-amber-400">
                                    <WarningIcon className="mt-0.5 size-3.5 shrink-0" />
                                    <span className="text-xs whitespace-normal">{w}</span>
                                  </span>
                                ))}
                              </span>
                            ) : null}
                          </TableCell>
                        </TableRow>
                      )
                    })}
                  </TableBody>
                </Table>
              </div>
            </>
          )}
        </>
      )}
    </>
  )
}
