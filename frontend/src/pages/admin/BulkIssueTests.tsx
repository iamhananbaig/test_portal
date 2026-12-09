import { useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { useMutation } from '@tanstack/react-query'
import { DownloadSimpleIcon, FileXlsIcon, MagnifyingGlassIcon, UsersThreeIcon, WarningCircleIcon } from '@phosphor-icons/react'

import { PageHeader } from '@/components/app/app-layout'
import { BulkGenerateDialog } from '@/components/app/bulk-generate-dialog'
import { ErrorAlert } from '@/components/app/shared'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Spinner } from '@/components/ui/spinner'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'
import type { Person } from '@/lib/types'
import api from '@/services/api'

interface Resolved {
  people: { person: Person; warnings: string[] }[]
  not_found: string[]
  left: { employee_id: string; name: string }[]
  duplicates: string[]
}

/** Issue tests to many employees at once: paste employee IDs or upload a file, check the list, then pick a profile and window. */
export default function BulkIssueTests() {
  const navigate = useNavigate()
  const fileRef = useRef<HTMLInputElement>(null)
  const [source, setSource] = useState<'paste' | 'file'>('paste')
  const [text, setText] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [excluded, setExcluded] = useState<Set<number>>(new Set())
  const [issuing, setIssuing] = useState(false)

  const resolve = useMutation({
    mutationFn: async () => {
      if (source === 'file' && file) {
        const form = new FormData()
        form.append('file', file)
        return (await api.post<Resolved>('/tests/bulk/resolve', form, { headers: { 'Content-Type': 'multipart/form-data' } })).data
      }
      return (await api.post<Resolved>('/tests/bulk/resolve', { employee_ids: text })).data
    },
    onSuccess: () => setExcluded(new Set()),
  })

  const found = resolve.data
  const chosen = found?.people.filter((p) => !excluded.has(p.person.id)).map((p) => p.person) ?? []
  const pasteCount = text.split(/[\s,;]+/).filter(Boolean).length

  const toggle = (id: number, on: boolean) =>
    setExcluded((prev) => {
      const next = new Set(prev)
      if (on) next.delete(id)
      else next.add(id)
      return next
    })

  const downloadTemplate = () => {
    const url = URL.createObjectURL(new Blob(['Employee ID\n'], { type: 'text/csv' }))
    const link = document.createElement('a')
    link.href = url
    link.download = 'employee-ids.csv'
    link.click()
    URL.revokeObjectURL(url)
  }

  return (
    <>
      <PageHeader
        title="Issue tests in bulk"
        description="Paste employee IDs or upload a spreadsheet, check who was found, then choose the test profile and the time window."
        back={{ to: '/admin/tests', label: 'Tests' }}
      />

      <div className="grid gap-4">
        <Card>
          <CardHeader>
            <CardTitle>1. Who takes the test</CardTitle>
            <CardDescription>Employees are matched by their current employee ID.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4">
            <Tabs value={source} onValueChange={(v) => setSource(v as 'paste' | 'file')}>
              <TabsList>
                <TabsTrigger value="paste">Paste employee IDs</TabsTrigger>
                <TabsTrigger value="file">Upload Excel / CSV</TabsTrigger>
              </TabsList>
            </Tabs>

            {source === 'paste' ? (
              <div className="grid gap-1.5">
                <Textarea
                  aria-label="Employee IDs"
                  rows={8}
                  className="font-mono"
                  placeholder={'EMP-101\nEMP-102\nEMP-103'}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                />
                <p className="text-xs text-muted-foreground">
                  One per line, or separated by commas or spaces — a column copied from Excel works. {pasteCount > 0 && `${pasteCount} entered.`}
                </p>
              </div>
            ) : (
              <div className="grid gap-2">
                <button
                  type="button"
                  className="flex flex-col items-center justify-center rounded-lg border border-dashed p-6 text-center hover:bg-muted/40"
                  onClick={() => fileRef.current?.click()}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault()
                    const f = e.dataTransfer.files?.[0]
                    if (f) setFile(f)
                  }}
                >
                  <FileXlsIcon className="mb-2 size-8 text-muted-foreground" />
                  <span className="text-sm font-medium">{file ? file.name : 'Drop the file here, or click to choose it'}</span>
                  <span className="mt-1 text-xs text-muted-foreground">
                    .xlsx or .csv with an “Employee ID” column (otherwise the first column is used).
                  </span>
                </button>
                <input
                  ref={fileRef}
                  type="file"
                  accept=".xlsx,.csv"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0]
                    if (f) setFile(f)
                    e.target.value = ''
                  }}
                />
                <div>
                  <Button size="xs" variant="ghost" onClick={downloadTemplate}>
                    <DownloadSimpleIcon /> Template
                  </Button>
                </div>
              </div>
            )}

            <ErrorAlert error={resolve.error} />
            <div>
              <Button disabled={resolve.isPending || (source === 'paste' ? !text.trim() : !file)} onClick={() => resolve.mutate()}>
                {resolve.isPending ? <Spinner /> : <MagnifyingGlassIcon />} Find employees
              </Button>
            </div>
          </CardContent>
        </Card>

        {found && (
          <Card>
            <CardHeader>
              <CardTitle>2. Check the list</CardTitle>
              <CardDescription>
                {found.people.length} found · {chosen.length} selected. Untick anyone who shouldn't get a test.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4">
              <Problems found={found} />

              {found.people.length > 0 && (
                <div className="max-h-[50vh] overflow-auto rounded-md border">
                  <Table sticky>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="w-8">
                          <Checkbox
                            aria-label="Select all"
                            checked={excluded.size === 0}
                            indeterminate={excluded.size > 0 && excluded.size < found.people.length}
                            onCheckedChange={(on) => setExcluded(on === true ? new Set() : new Set(found.people.map((p) => p.person.id)))}
                          />
                        </TableHead>
                        <TableHead>Employee ID</TableHead>
                        <TableHead>Name</TableHead>
                        <TableHead>Department</TableHead>
                        <TableHead>Notes</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {found.people.map(({ person, warnings }) => (
                        <TableRow key={person.id}>
                          <TableCell>
                            <Checkbox aria-label={`Include ${person.name}`} checked={!excluded.has(person.id)} onCheckedChange={(on) => toggle(person.id, on === true)} />
                          </TableCell>
                          <TableCell className="font-mono text-xs">{person.employee_id}</TableCell>
                          <TableCell className="font-medium">{person.name}</TableCell>
                          <TableCell className="text-muted-foreground">{person.department ?? '—'}</TableCell>
                          <TableCell className="text-xs text-amber-700 dark:text-amber-400">{warnings.join(' ')}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}

              <div>
                <Button disabled={chosen.length === 0} onClick={() => setIssuing(true)}>
                  <UsersThreeIcon /> Choose profile and time for {chosen.length} {chosen.length === 1 ? 'person' : 'people'}
                </Button>
              </div>
            </CardContent>
          </Card>
        )}
      </div>

      {issuing && (
        <BulkGenerateDialog
          people={chosen}
          onClose={(done) => {
            setIssuing(false)
            if (done) navigate('/admin/tests')
          }}
        />
      )}
    </>
  )
}

function Problems({ found }: { found: Resolved }) {
  const notes = [
    found.not_found.length > 0 && `Not found (${found.not_found.length}): ${found.not_found.join(', ')}`,
    found.left.length > 0 && `Left the company, skipped (${found.left.length}): ${found.left.map((p) => `${p.employee_id} ${p.name}`).join(', ')}`,
    found.duplicates.length > 0 && `Listed more than once, counted once: ${found.duplicates.join(', ')}`,
  ].filter(Boolean) as string[]

  if (notes.length === 0) return null
  return (
    <ul className="grid gap-1 rounded-md border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-800 dark:text-amber-300">
      {notes.map((n) => (
        <li key={n} className="flex gap-2">
          <WarningCircleIcon className="mt-0.5 size-4 shrink-0" />
          <span className="break-words">{n}</span>
        </li>
      ))}
    </ul>
  )
}
