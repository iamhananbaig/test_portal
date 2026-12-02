import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTable } from '@tanstack/react-table'
import { DownloadSimpleIcon, PencilSimpleIcon, PlusIcon } from '@phosphor-icons/react'

import { PageHeader } from '@/components/app/app-layout'
import { DataTable } from '@/components/app/data-table'
import { columnHelper, features } from '@/components/app/data-table-columns'
import { Score } from '@/components/app/score'
import { Description, ErrorAlert, Loading, Stat, StatusBadge } from '@/components/app/shared'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'
import { Textarea } from '@/components/ui/textarea'
import { errorMessage, fieldErrors } from '@/lib/errors'
import { toast } from '@/lib/toast'
import { formatDateTime, formatMarks, percent } from '@/lib/utils'
import api from '@/services/api'

interface CandidateTestRow {
  id: number
  test_id: string
  status: string
  total_marks: number
  obtained_marks: number | null
  created_at: string
}

interface CandidateData {
  id: number
  name: string
  cnic: string
  email: string | null
  phone: string | null
  cv_path: string | null
  excel_score: number | null
  excel_remarks: string | null
  tests: CandidateTestRow[]
  total_tests: number
}

const helper = columnHelper<CandidateTestRow>()

const columns = helper.columns([
  helper.accessor('test_id', {
    header: 'Test ID',
    meta: { mobile: 'title' },
    cell: (info) => <span className="font-mono text-xs font-semibold">{info.getValue()}</span>,
  }),
  helper.accessor('created_at', { header: 'Issued', cell: (info) => formatDateTime(info.getValue()) }),
  helper.accessor('obtained_marks', {
    header: 'Score',
    cell: (info) => (
      <Score obtained={info.getValue()} total={info.row.original.total_marks} provisional={info.row.original.status === 'pending_review'} />
    ),
  }),
  helper.accessor('status', {
    header: 'Status',
    meta: { mobile: 'subtitle' },
    cell: (info) => <StatusBadge status={info.getValue()} />,
  }),
])

export default function CandidateDetail() {
  const { id } = useParams()
  const navigate = useNavigate()
  const [editingExcel, setEditingExcel] = useState(false)

  const query = useQuery({
    queryKey: ['candidate', id],
    queryFn: async () => (await api.get<{ data: CandidateData }>(`/candidates/${id}`)).data.data,
  })

  const downloadCv = useMutation({
    mutationFn: async (c: CandidateData) => {
      const response = await api.get<Blob>(`/candidates/${c.id}/cv`, { responseType: 'blob' })
      const url = URL.createObjectURL(response.data)
      const link = document.createElement('a')
      link.href = url
      link.download = `${c.name}.${c.cv_path?.split('.').pop() || 'pdf'}`
      link.click()
      URL.revokeObjectURL(url)
    },
    onError: (e) => toast.error(errorMessage(e)),
  })

  const tests = useMemo(() => query.data?.tests ?? [], [query.data])
  const table = useTable({
    features,
    columns,
    data: tests,
    getRowId: (t) => String(t.id),
    initialState: { pagination: { pageIndex: 0, pageSize: 25 } },
  })

  if (query.isPending) return <Loading />
  if (!query.data) return <ErrorAlert error={query.error} />

  const c = query.data
  const graded = c.tests.filter((t) => t.status === 'completed' && t.obtained_marks !== null)
  const pcts = graded.map((t) => percent(t.obtained_marks, t.total_marks)).filter((p): p is number => p !== null)
  const averagePct = pcts.length ? Math.round(pcts.reduce((a, b) => a + b, 0) / pcts.length) : null
  const bestPct = pcts.length ? Math.max(...pcts) : null

  return (
    <>
      <PageHeader title={c.name} description={<span className="font-mono">{c.cnic}</span>} back={{ to: '/admin/candidates', label: 'Candidates' }}>
        <Button size="sm" variant="outline" nativeButton={false} render={<Link to={`/admin/candidates/${c.id}/edit`} />}>
          <PencilSimpleIcon /> Edit
        </Button>
        <Button size="sm" nativeButton={false} render={<Link to={`/admin/tests/new?candidate=${c.id}`} />}>
          <PlusIcon /> Create test
        </Button>
      </PageHeader>

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Tests" value={c.total_tests} hint={`${graded.length} graded`} />
        <Stat label="Average score" value={averagePct !== null ? `${averagePct}%` : '—'} hint="Completed tests" />
        <Stat label="Best score" value={bestPct !== null ? `${bestPct}%` : '—'} />
        <Stat label="Excel score" value={c.excel_score !== null ? `${formatMarks(c.excel_score)} / 20` : '—'} />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Details</CardTitle>
          </CardHeader>
          <CardContent>
            <Description
              className="sm:grid-cols-2 lg:grid-cols-3"
              items={[
                { label: 'Email', value: c.email ? <a href={`mailto:${c.email}`} className="hover:underline">{c.email}</a> : '—' },
                { label: 'Phone', value: c.phone ? <a href={`tel:${c.phone}`} className="hover:underline">{c.phone}</a> : '—' },
                {
                  label: 'CV',
                  value: c.cv_path ? (
                    <Button size="xs" variant="outline" disabled={downloadCv.isPending} onClick={() => downloadCv.mutate(c)}>
                      <DownloadSimpleIcon /> Download
                    </Button>
                  ) : (
                    'Not uploaded'
                  ),
                },
              ]}
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Excel assessment</CardTitle>
            <CardAction>
              <Button size="sm" variant="ghost" onClick={() => setEditingExcel(true)}>
                {c.excel_score !== null ? 'Edit' : 'Add score'}
              </Button>
            </CardAction>
          </CardHeader>
          <CardContent>
            {c.excel_score !== null ? (
              <>
                <div className="text-lg font-semibold tabular-nums">{formatMarks(c.excel_score)} / 20</div>
                {c.excel_remarks && <p className="mt-1 text-sm whitespace-pre-wrap text-muted-foreground">{c.excel_remarks}</p>}
              </>
            ) : (
              <p className="text-sm text-muted-foreground">No practical Excel score recorded yet.</p>
            )}
          </CardContent>
        </Card>
      </div>

      <h2 className="mt-6 mb-2 text-sm font-semibold">Tests</h2>
      <DataTable
        table={table}
        pagination={tests.length > 25}
        onRowClick={(t) => {
          if (t.status === 'completed') navigate(`/admin/results/${t.id}`)
          else if (t.status === 'pending_review') navigate(`/admin/marking/${t.id}`)
        }}
        emptyMessage="No tests yet — use “Create test” to issue one."
      />

      {editingExcel && <ExcelDialog candidate={c} onClose={() => setEditingExcel(false)} />}
    </>
  )
}

function ExcelDialog({ candidate, onClose }: { candidate: CandidateData; onClose: () => void }) {
  const queryClient = useQueryClient()
  const [score, setScore] = useState(candidate.excel_score?.toString() ?? '')
  const [remarks, setRemarks] = useState(candidate.excel_remarks ?? '')

  const save = useMutation({
    mutationFn: () =>
      api.put(`/candidates/${candidate.id}/excel-score`, { excel_score: Number(score), excel_remarks: remarks.trim() || null }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['candidate', String(candidate.id)] })
      queryClient.invalidateQueries({ queryKey: ['candidates'] })
      toast.success('Excel score saved')
      onClose()
    },
  })

  const n = Number(score)
  const invalid = score === '' || Number.isNaN(n) || n < 0 || n > 20
  const errors = fieldErrors(save.error)

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Excel score — {candidate.name}</DialogTitle>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (!invalid) save.mutate()
          }}
        >
          <FieldGroup>
            <Field data-invalid={Boolean(errors.excel_score)}>
              <FieldLabel htmlFor="excel-score">Score out of 20</FieldLabel>
              <Input id="excel-score" type="number" min={0} max={20} step={0.5} autoFocus className="sm:max-w-32" value={score} onChange={(e) => setScore(e.target.value)} />
              {errors.excel_score ? <FieldError>{errors.excel_score[0]}</FieldError> : <FieldDescription>0 to 20, halves allowed.</FieldDescription>}
            </Field>
            <Field>
              <FieldLabel htmlFor="excel-remarks">Remarks (optional)</FieldLabel>
              <Textarea id="excel-remarks" rows={3} maxLength={1000} value={remarks} onChange={(e) => setRemarks(e.target.value)} />
            </Field>
            {save.error && !Object.keys(errors).length && <FieldError>{errorMessage(save.error)}</FieldError>}
          </FieldGroup>
          <DialogFooter className="mt-4">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={invalid || save.isPending}>
              {save.isPending && <Spinner />} Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
