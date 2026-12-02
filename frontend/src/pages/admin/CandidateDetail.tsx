import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTable } from '@tanstack/react-table'
import { ArrowsLeftRightIcon, BriefcaseIcon, DotsThreeIcon, DownloadSimpleIcon, IdentificationCardIcon, LinkIcon, LinkBreakIcon, PencilSimpleIcon, PlusIcon, SealCheckIcon, SignOutIcon, ArrowCounterClockwiseIcon } from '@phosphor-icons/react'

import { PageHeader } from '@/components/app/app-layout'
import { Can } from '@/components/app/can'
import { ConfirmDialog } from '@/components/app/confirm-dialog'
import { ChangeEmployeeIdDialog, EmploymentDialog, LeaveDialog } from '@/components/app/employment-dialogs'
import { LinkTestsDialog } from '@/components/app/link-tests-dialog'
import { ScoreTrendChart } from '@/components/app/score-trend-chart'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { LEAVING_REASONS, type Person } from '@/lib/types'
import { DataTable } from '@/components/app/data-table'
import { TestIdLink } from '@/components/app/test-id-link'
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
import { formatDate, formatDateTime, formatMarks, percent } from '@/lib/utils'
import api from '@/services/api'

interface CandidateTestRow {
  id: number
  test_id: string
  status: string
  total_marks: number
  obtained_marks: number | null
  created_at: string
  submitted_at: string | null
  pass_percent: number | null
  passed: boolean | null
}

interface IdChange {
  id: number
  old_employee_id: string | null
  new_employee_id: string | null
  reason: string | null
  changed_by: string | null
  changed_at: string
}

interface CandidateData extends Person {
  tests: CandidateTestRow[]
  total_tests: number
  employee_id_history: IdChange[]
}

const helper = columnHelper<CandidateTestRow>()

function makeColumns(onUnlink: (t: CandidateTestRow) => void) {
  return helper.columns([
    helper.accessor('test_id', {
      header: 'Test ID',
      meta: { mobile: 'title' },
      cell: (info) => <TestIdLink id={info.row.original.id} testId={info.getValue()} />,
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
    helper.display({
      id: 'actions',
      meta: { align: 'right', mobile: 'hide', className: 'w-10' },
      cell: ({ row }) => (
        <div onClick={(e) => e.stopPropagation()}>
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label={`Actions for ${row.original.test_id}`} />}>
              <DotsThreeIcon weight="bold" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => onUnlink(row.original)}>
                <LinkBreakIcon /> Unlink from this person
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      ),
    }),
  ])
}

export default function CandidateDetail() {
  const { id } = useParams()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [editingExcel, setEditingExcel] = useState(false)
  const [employmentDialog, setEmploymentDialog] = useState<'hire' | 'confirm' | 'change-id' | 'leave' | null>(null)
  const [linking, setLinking] = useState(false)
  const [unlinking, setUnlinking] = useState<CandidateTestRow | null>(null)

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

  const unlink = useMutation({
    mutationFn: (t: CandidateTestRow) => api.delete(`/candidates/${id}/tests/${t.id}`),
    onSuccess: (_, t) => {
      queryClient.invalidateQueries({ queryKey: ['candidate', id] })
      queryClient.invalidateQueries({ queryKey: ['report'] })
      toast.success(`${t.test_id} unlinked`)
    },
    onError: (e) => toast.error(errorMessage(e)),
  })

  const columns = useMemo(() => makeColumns(setUnlinking), [])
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
      <PageHeader
        title={
          <>
            {c.name} <StatusBadge status={c.employment_status} />
          </>
        }
        description={
          [c.employee_id, c.designation, c.department].filter(Boolean).join(' · ') || (c.employment_status === 'candidate' ? 'Job candidate' : 'No employee ID yet')
        }
        back={{ to: '/admin/candidates', label: 'People' }}
      >
        <Can perm="manage">
        <Button size="sm" variant="outline" nativeButton={false} render={<Link to={`/admin/candidates/${c.id}/edit`} />}>
          <PencilSimpleIcon /> Edit
        </Button>
        {c.employment_status === 'candidate' && (
          <Button size="sm" variant="outline" onClick={() => setEmploymentDialog('hire')}>
            <BriefcaseIcon /> Mark as hired
          </Button>
        )}
        {c.employment_status === 'probation' && (
          <Button size="sm" variant="outline" onClick={() => setEmploymentDialog('confirm')}>
            <SealCheckIcon /> Confirm employment
          </Button>
        )}
        {(c.employment_status === 'probation' || c.employment_status === 'confirmed') && (
          <Button size="sm" variant="ghost" onClick={() => setEmploymentDialog('leave')}>
            <SignOutIcon /> Mark as left
          </Button>
        )}
        {c.employment_status === 'left' && (
          <Button size="sm" variant="outline" onClick={() => setEmploymentDialog('hire')}>
            <ArrowCounterClockwiseIcon /> Rehire
          </Button>
        )}
        <Button size="sm" nativeButton={false} render={<Link to={`/admin/tests/new?candidate=${c.id}`} />}>
          <PlusIcon /> Create test
        </Button>
        </Can>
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
                { label: 'CNIC', value: c.cnic ? <span className="font-mono">{c.cnic}</span> : 'Not recorded' },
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

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <IdentificationCardIcon className="size-4 text-muted-foreground" /> Employment
            </CardTitle>
            <Can perm="manage">
              <CardAction>
                <Button size="sm" variant="ghost" onClick={() => setEmploymentDialog('change-id')}>
                  <ArrowsLeftRightIcon /> Change employee ID
                </Button>
              </CardAction>
            </Can>
          </CardHeader>
          <CardContent>
            <Description
              className="sm:grid-cols-3"
              items={[
                { label: 'Status', value: <StatusBadge status={c.employment_status} /> },
                { label: 'Employee ID', value: c.employee_id ? <span className="font-mono">{c.employee_id}</span> : 'Not assigned' },
                { label: 'Department', value: c.department ?? '—' },
                { label: 'Designation', value: c.designation ?? '—' },
                { label: 'Joined', value: c.hired_on ? formatDate(c.hired_on) : '—' },
                { label: 'Confirmed', value: c.confirmed_on ? formatDate(c.confirmed_on) : '—' },
                ...(c.employment_status === 'left'
                  ? [
                      { label: 'Left on', value: c.left_on ? formatDate(c.left_on) : '—' },
                      { label: 'Reason', value: LEAVING_REASONS.find((r) => r.value === c.leaving_reason)?.label ?? '—' },
                      { label: 'Remarks', value: c.leaving_remarks ?? '—' },
                    ]
                  : []),
              ]}
            />
            {!c.employee_id && c.employment_status !== 'candidate' && (
              <p className="mt-3 text-xs text-amber-700 dark:text-amber-400">Appraisal reports only include people with an employee ID.</p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Employee ID history</CardTitle>
          </CardHeader>
          <CardContent>
            {c.employee_id_history.length === 0 ? (
              <p className="text-sm text-muted-foreground">No changes yet.</p>
            ) : (
              <ol className="grid gap-2 text-sm">
                {c.employee_id_history.map((h) => (
                  <li key={h.id} className="border-l-2 pl-3">
                    <div className="font-mono text-xs">
                      {h.old_employee_id ?? '—'} → <span className="font-semibold">{h.new_employee_id ?? '(removed)'}</span>
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {h.reason} · {formatDateTime(h.changed_at)}
                      {h.changed_by ? ` · ${h.changed_by}` : ''}
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </CardContent>
        </Card>
      </div>

      {graded.length > 0 && (
        <div className="mt-4">
          <ScoreTrendChart
            points={graded.map((t) => ({
              id: t.id,
              test_id: t.test_id,
              date: t.submitted_at ?? t.created_at,
              percent: percent(t.obtained_marks, t.total_marks) ?? 0,
              pass_percent: t.pass_percent,
            }))}
            onOpen={(testId) => navigate(`/admin/tests/${testId}`)}
          />
        </div>
      )}

      <div className="mt-6 mb-2 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">Tests</h2>
        <Can perm="manage">
          <Button size="sm" variant="outline" onClick={() => setLinking(true)}>
            <LinkIcon /> Link past tests
          </Button>
        </Can>
      </div>
      <DataTable
        table={table}
        pagination={tests.length > 25}
        onRowClick={(t) => navigate(`/admin/tests/${t.id}`)}
        emptyMessage="No tests yet — use “Create test”, or “Link past tests” to attach a hiring test taken before this record existed."
      />

      {editingExcel && <ExcelDialog candidate={c} onClose={() => setEditingExcel(false)} />}
      {(employmentDialog === 'hire' || employmentDialog === 'confirm') && (
        <EmploymentDialog person={c} mode={employmentDialog} onClose={() => setEmploymentDialog(null)} />
      )}
      {employmentDialog === 'change-id' && <ChangeEmployeeIdDialog person={c} onClose={() => setEmploymentDialog(null)} />}
      {employmentDialog === 'leave' && <LeaveDialog person={c} onClose={() => setEmploymentDialog(null)} />}
      {linking && <LinkTestsDialog person={c} onClose={() => setLinking(false)} />}
      <ConfirmDialog
        open={unlinking !== null}
        onOpenChange={(open) => !open && setUnlinking(null)}
        title={`Unlink ${unlinking?.test_id ?? 'test'} from ${c.name}?`}
        description="The test and its result are kept; it just won't be attached to this person (or count in their reports) until linked again."
        confirmLabel="Unlink"
        onConfirm={() => unlinking && unlink.mutate(unlinking)}
      />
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
