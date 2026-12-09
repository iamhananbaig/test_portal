import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTable } from '@tanstack/react-table'
import { ListPlusIcon, PencilSimpleIcon, PlusIcon } from '@phosphor-icons/react'
import { useSearchParams } from 'react-router'

import { PageHeader } from '@/components/app/app-layout'
import { DataTable } from '@/components/app/data-table'
import { columnHelper, features } from '@/components/app/data-table-columns'
import { ErrorAlert, Loading } from '@/components/app/shared'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { errorMessage, fieldErrors } from '@/lib/errors'
import { toast } from '@/lib/toast'
import api from '@/services/api'

type ListType = 'department' | 'designation'

interface LookupRow {
  id: number
  type: ListType
  name: string
  is_active: boolean
  people_count: number
}

const helper = columnHelper<LookupRow>()
const LABEL: Record<ListType, string> = { department: 'Department', designation: 'Designation' }

export default function Lists() {
  const queryClient = useQueryClient()
  const [params, setParams] = useSearchParams()
  const type = (params.get('type') as ListType) || 'department'
  const [editing, setEditing] = useState<LookupRow | 'new' | null>(null)
  const [bulkOpen, setBulkOpen] = useState(false)

  const query = useQuery({
    queryKey: ['lookups', type],
    queryFn: async () => (await api.get<{ data: LookupRow[] }>('/lookups', { params: { type } })).data.data,
  })

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['lookups'] })
    queryClient.invalidateQueries({ queryKey: ['candidates'] })
  }

  const toggle = useMutation({
    mutationFn: (l: LookupRow) => api.put(`/lookups/${l.id}`, { is_active: !l.is_active }),
    onSuccess: (_, l) => {
      invalidate()
      toast.success(l.is_active ? `${l.name} hidden from forms` : `${l.name} available again`)
    },
    onError: (e) => toast.error(errorMessage(e)),
  })

  const columns = useMemo(
    () =>
      helper.columns([
        helper.accessor('name', { header: 'Name', meta: { mobile: 'title' }, cell: (info) => <span className="font-medium">{info.getValue()}</span> }),
        helper.accessor('people_count', {
          header: 'People',
          meta: { align: 'right' },
          cell: (info) => <span className="tabular-nums">{info.getValue()}</span>,
        }),
        helper.accessor('is_active', {
          header: 'In use for new entries',
          cell: (info) => (
            <span onClick={(e) => e.stopPropagation()}>
              <Switch size="sm" checked={info.getValue()} disabled={toggle.isPending} onCheckedChange={() => toggle.mutate(info.row.original)} aria-label="Active" />
            </span>
          ),
        }),
        helper.display({
          id: 'edit',
          meta: { align: 'right', mobile: 'hide', className: 'w-10' },
          cell: ({ row }) => (
            <Button variant="ghost" size="icon-sm" aria-label={`Rename ${row.original.name}`} onClick={(e) => { e.stopPropagation(); setEditing(row.original) }}>
              <PencilSimpleIcon />
            </Button>
          ),
        }),
      ]),
    [toggle],
  )

  const table = useTable({ features, columns, data: query.data ?? [], getRowId: (l) => String(l.id), initialState: { pagination: { pageIndex: 0, pageSize: 50 }, sorting: [{ id: 'name', desc: false }] } })

  return (
    <>
      <PageHeader
        title="Departments & designations"
        description="The lists people's department and designation are chosen from, so reports group correctly. Renaming updates everyone who has it; switching one off hides it from forms but keeps it on existing people."
      >
        <Button size="sm" variant="outline" onClick={() => setBulkOpen(true)}>
          <ListPlusIcon /> Bulk add
        </Button>
        <Button size="sm" onClick={() => setEditing('new')}>
          <PlusIcon /> Add {LABEL[type].toLowerCase()}
        </Button>
      </PageHeader>
      <Tabs value={type} onValueChange={(v) => setParams({ type: String(v) }, { replace: true })} className="mb-3">
        <TabsList>
          <TabsTrigger value="department">Departments</TabsTrigger>
          <TabsTrigger value="designation">Designations</TabsTrigger>
        </TabsList>
      </Tabs>
      <ErrorAlert error={query.error} />
      {query.isPending ? (
        <Loading />
      ) : (
        <DataTable table={table} onRowClick={(l) => setEditing(l)} emptyMessage={`No ${LABEL[type].toLowerCase()}s yet — add the first one.`} />
      )}
      {bulkOpen && <BulkLookupDialog type={type} onClose={() => setBulkOpen(false)} onSaved={invalidate} />}
      {editing !== null && <LookupDialog type={type} lookup={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={invalidate} />}
    </>
  )
}

function LookupDialog({ type, lookup, onClose, onSaved }: { type: ListType; lookup: LookupRow | null; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(lookup?.name ?? '')
  const save = useMutation({
    mutationFn: async () => {
      if (lookup) await api.put(`/lookups/${lookup.id}`, { name })
      else await api.post('/lookups', { type, name })
    },
    onSuccess: () => {
      onSaved()
      toast.success(lookup ? 'Renamed' : `${LABEL[type]} added`)
      onClose()
    },
  })
  const errors = fieldErrors(save.error)

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{lookup ? `Rename ${lookup.name}` : `New ${LABEL[type].toLowerCase()}`}</DialogTitle>
          {lookup && lookup.people_count > 0 && (
            <DialogDescription>
              {lookup.people_count} {lookup.people_count === 1 ? 'person has' : 'people have'} this {LABEL[type].toLowerCase()} — they'll all get the new name.
            </DialogDescription>
          )}
        </DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            save.mutate()
          }}
        >
          <FieldGroup>
            <Field data-invalid={Boolean(errors.name)}>
              <FieldLabel htmlFor="lookup-name">Name</FieldLabel>
              <Input id="lookup-name" autoFocus required maxLength={255} value={name} onChange={(e) => setName(e.target.value)} />
              {errors.name && <FieldError>{errors.name[0]}</FieldError>}
            </Field>
            {save.error && !Object.keys(errors).length && <FieldError>{errorMessage(save.error)}</FieldError>}
          </FieldGroup>
          <DialogFooter className="mt-4">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={save.isPending || !name.trim() || name.trim() === lookup?.name}>
              {save.isPending && <Spinner />} {lookup ? 'Rename' : 'Add'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function BulkLookupDialog({ type, onClose, onSaved }: { type: ListType; onClose: () => void; onSaved: () => void }) {
  const [text, setText] = useState('')
  const names = text
    .split(/\r?\n/)
    .map((n) => n.trim())
    .filter(Boolean)
  const plural = `${LABEL[type].toLowerCase()}s`

  const save = useMutation({
    mutationFn: async () => (await api.post<{ created: string[]; skipped: number }>('/lookups/bulk', { type, names })).data,
    onSuccess: ({ created, skipped }) => {
      onSaved()
      toast.success(
        created.length ? `${created.length} ${created.length === 1 ? LABEL[type].toLowerCase() : plural} added` : `No new ${plural}`,
        skipped ? `${skipped} already in the list ${skipped === 1 ? 'was' : 'were'} skipped.` : undefined,
      )
      onClose()
    },
  })
  const errors = fieldErrors(save.error)
  const error = errors.names?.[0] ?? Object.entries(errors).find(([k]) => k.startsWith('names.'))?.[1][0]

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Bulk add {plural}</DialogTitle>
          <DialogDescription>One per line — paste a column straight from Excel. Names already in the list are skipped.</DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            save.mutate()
          }}
        >
          <FieldGroup>
            <Field data-invalid={Boolean(error)}>
              <FieldLabel htmlFor="lookup-names">{LABEL[type]}s</FieldLabel>
              <Textarea id="lookup-names" autoFocus rows={10} value={text} onChange={(e) => setText(e.target.value)} placeholder={type === 'department' ? 'Finance\nSales\nHR' : 'Analyst\nAssociate\nManager'} />
              {error && <FieldError>{error}</FieldError>}
            </Field>
            {save.error && !Object.keys(errors).length && <FieldError>{errorMessage(save.error)}</FieldError>}
          </FieldGroup>
          <DialogFooter className="mt-4">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={save.isPending || !names.length}>
              {save.isPending && <Spinner />} Add {names.length || ''}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
