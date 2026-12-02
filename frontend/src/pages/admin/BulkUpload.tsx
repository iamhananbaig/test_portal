import { useRef, useState } from 'react'
import { Link } from 'react-router'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { CheckCircleIcon, DownloadSimpleIcon, FileXlsIcon, WarningCircleIcon, XIcon } from '@phosphor-icons/react'

import { PageHeader } from '@/components/app/app-layout'
import { ErrorAlert, Stat } from '@/components/app/shared'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Spinner } from '@/components/ui/spinner'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { errorMessage } from '@/lib/errors'
import { toast } from '@/lib/toast'
import { cn } from '@/lib/utils'
import api from '@/services/api'

interface ValidatedRow {
  row: number
  category: string
  question: string
  option_a: string
  option_b: string
  option_c: string
  option_d: string
  correct_answer: string
  marks: string | number
  errors: string[]
}

interface ValidateResponse {
  total_rows: number
  valid_count: number
  invalid_count: number
  rows: ValidatedRow[]
}

interface ImportResponse {
  imported: number
  failed: number
  errors: { row: number; error: string }[]
}

const MAX_BYTES = 10 * 1024 * 1024

export default function BulkUpload() {
  const queryClient = useQueryClient()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File | null>(null)
  const [dragOver, setDragOver] = useState(false)
  const [problemsOnly, setProblemsOnly] = useState(false)

  const validate = useMutation({
    mutationFn: async (f: File) => {
      const formData = new FormData()
      formData.append('file', f)
      return (
        await api.post<ValidateResponse>('/questions/validate-upload', formData, {
          headers: { 'Content-Type': 'multipart/form-data' },
        })
      ).data
    },
  })

  const importRows = useMutation({
    mutationFn: async (rows: ValidatedRow[]) => (await api.post<ImportResponse>('/questions/bulk-import', { rows })).data,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['questions'] })
      queryClient.invalidateQueries({ queryKey: ['categories'] })
    },
  })

  const downloadSample = useMutation({
    mutationFn: async () => {
      const response = await api.get<Blob>('/questions/sample-download', { responseType: 'blob' })
      const url = URL.createObjectURL(response.data)
      const link = document.createElement('a')
      link.href = url
      link.download = 'sample-mcq-upload.xlsx'
      link.click()
      URL.revokeObjectURL(url)
    },
    onError: (e) => toast.error(errorMessage(e)),
  })

  const pick = (f: File) => {
    if (!/\.(xlsx|csv)$/i.test(f.name)) {
      toast.error('Unsupported file', 'Upload an .xlsx or .csv file. Save older .xls files as .xlsx first.')
      return
    }
    if (f.size > MAX_BYTES) {
      toast.error('File too large', 'The limit is 10 MB.')
      return
    }
    setFile(f)
    importRows.reset()
    validate.mutate(f)
  }

  const reset = () => {
    setFile(null)
    validate.reset()
    importRows.reset()
    setProblemsOnly(false)
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  const preview = validate.data
  const validRows = preview?.rows.filter((r) => r.errors.length === 0) ?? []
  const shownRows = preview ? (problemsOnly ? preview.rows.filter((r) => r.errors.length > 0) : preview.rows) : []
  const result = importRows.data

  return (
    <>
      <PageHeader
        title="Bulk upload"
        description="Add many MCQs at once from a spreadsheet. Check the preview, then import the valid rows."
        back={{ to: '/admin/questions', label: 'Questions' }}
      >
        <Button size="sm" variant="outline" disabled={downloadSample.isPending} onClick={() => downloadSample.mutate()}>
          <DownloadSimpleIcon /> Sample file
        </Button>
      </PageHeader>

      {result ? (
        <Card className="max-w-2xl">
          <CardContent className="space-y-4">
            <div className="flex items-start gap-3">
              <CheckCircleIcon className="mt-0.5 size-6 shrink-0 text-emerald-600 dark:text-emerald-400" weight="fill" />
              <div>
                <h2 className="font-semibold">
                  {result.imported} question{result.imported === 1 ? '' : 's'} imported
                </h2>
                <p className="text-sm text-muted-foreground">
                  They are active and can be drawn into new tests now.
                  {result.failed > 0 && ` ${result.failed} row${result.failed === 1 ? '' : 's'} failed — see below.`}
                </p>
              </div>
            </div>
            {result.errors.length > 0 && (
              <ul className="list-disc space-y-0.5 rounded-md border border-destructive/30 bg-destructive/5 py-2 pr-3 pl-7 text-sm">
                {result.errors.map((err) => (
                  <li key={err.row}>
                    Row {err.row}: {err.error}
                  </li>
                ))}
              </ul>
            )}
            <div className="flex gap-2">
              <Button variant="outline" onClick={reset}>
                Upload another file
              </Button>
              <Button nativeButton={false} render={<Link to="/admin/questions" />}>Go to questions</Button>
            </div>
          </CardContent>
        </Card>
      ) : !file ? (
        <Card className="max-w-2xl">
          <CardContent>
            <button
              type="button"
              onDrop={(e) => {
                e.preventDefault()
                setDragOver(false)
                const dropped = e.dataTransfer.files[0]
                if (dropped) pick(dropped)
              }}
              onDragOver={(e) => {
                e.preventDefault()
                setDragOver(true)
              }}
              onDragLeave={() => setDragOver(false)}
              onClick={() => fileInputRef.current?.click()}
              className={cn(
                'flex w-full flex-col items-center justify-center rounded-lg border-2 border-dashed p-10 text-center transition-colors',
                dragOver ? 'border-primary bg-primary/5' : 'hover:border-primary/50 hover:bg-muted/40',
              )}
            >
              <FileXlsIcon className="mb-2 size-9 text-muted-foreground" />
              <span className="text-sm font-medium">Drop a spreadsheet here, or click to choose one</span>
              <span className="mt-1 text-xs text-muted-foreground">.xlsx or .csv, up to 10 MB</span>
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.csv"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) pick(f)
              }}
            />
            <ol className="mt-4 list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
              <li>Download the sample file and keep its columns: Category, Question, Option A–D, Correct Answer (A–D), Marks.</li>
              <li>The category must already exist (exact name). Numbers and “0” are fine as options.</li>
              <li>Upload it, review the preview, then import. Rows with problems are skipped.</li>
            </ol>
          </CardContent>
        </Card>
      ) : (
        <>
          <div className="mb-4 flex flex-wrap items-center gap-2 rounded-md border bg-muted/40 px-3 py-2 text-sm">
            <FileXlsIcon className="size-4 text-muted-foreground" />
            <span className="font-medium">{file.name}</span>
            <span className="text-muted-foreground">{(file.size / 1024).toFixed(1)} KB</span>
            {validate.isPending && (
              <span className="flex items-center gap-1.5 text-muted-foreground">
                <Spinner /> Checking rows…
              </span>
            )}
            <Button variant="ghost" size="icon-sm" className="ml-auto" aria-label="Choose a different file" onClick={reset}>
              <XIcon />
            </Button>
          </div>

          <ErrorAlert error={validate.error ?? importRows.error} />

          {preview && (
            <>
              <div className="mb-4 grid grid-cols-3 gap-3 sm:max-w-xl">
                <Stat label="Rows" value={preview.total_rows} />
                <Stat label="Ready to import" value={preview.valid_count} />
                <Stat label="With problems" value={preview.invalid_count} tone={preview.invalid_count ? 'danger' : undefined} />
              </div>

              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <label className="flex items-center gap-2 text-sm">
                  <Checkbox checked={problemsOnly} onCheckedChange={(on) => setProblemsOnly(on === true)} disabled={!preview.invalid_count} />
                  Show only rows with problems
                </label>
                <div className="flex gap-2">
                  <Button variant="outline" onClick={reset}>
                    Cancel
                  </Button>
                  <Button disabled={!validRows.length || importRows.isPending} onClick={() => importRows.mutate(validRows)}>
                    {importRows.isPending && <Spinner />} Import {validRows.length} question{validRows.length === 1 ? '' : 's'}
                  </Button>
                </div>
              </div>

              <div className="max-h-[60vh] overflow-auto rounded-lg border">
                <Table sticky>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-10">Row</TableHead>
                      <TableHead>Category</TableHead>
                      <TableHead>Question</TableHead>
                      <TableHead>A</TableHead>
                      <TableHead>B</TableHead>
                      <TableHead>C</TableHead>
                      <TableHead>D</TableHead>
                      <TableHead>Answer</TableHead>
                      <TableHead className="text-right">Marks</TableHead>
                      <TableHead>Check</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {shownRows.map((row) => {
                      const bad = row.errors.length > 0
                      return (
                        <TableRow key={row.row} className={cn(bad && 'bg-destructive/5')}>
                          <TableCell className="text-muted-foreground tabular-nums">{row.row}</TableCell>
                          <TableCell>{row.category || '—'}</TableCell>
                          <TableCell className="max-w-64 truncate" title={row.question}>
                            {row.question || '—'}
                          </TableCell>
                          {(['option_a', 'option_b', 'option_c', 'option_d'] as const).map((k) => (
                            <TableCell
                              key={k}
                              className={cn(
                                'max-w-32 truncate',
                                row.correct_answer === k.slice(-1).toUpperCase() && 'font-medium text-emerald-700 dark:text-emerald-400',
                              )}
                            >
                              {row[k]}
                            </TableCell>
                          ))}
                          <TableCell className="font-medium">{row.correct_answer}</TableCell>
                          <TableCell className="text-right tabular-nums">{row.marks}</TableCell>
                          <TableCell>
                            {bad ? (
                              <span className="flex items-start gap-1 text-destructive">
                                <WarningCircleIcon className="mt-0.5 size-3.5 shrink-0" />
                                <span className="text-xs whitespace-normal">{row.errors.join('; ')}</span>
                              </span>
                            ) : (
                              <span className="flex items-center gap-1 text-xs text-emerald-700 dark:text-emerald-400">
                                <CheckCircleIcon className="size-3.5" /> OK
                              </span>
                            )}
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
