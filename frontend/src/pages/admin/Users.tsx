import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTable } from '@tanstack/react-table'
import { PlusIcon } from '@phosphor-icons/react'

import { PageHeader } from '@/components/app/app-layout'
import { DataTable } from '@/components/app/data-table'
import { columnHelper, features } from '@/components/app/data-table-columns'
import { ErrorAlert, Loading } from '@/components/app/shared'
import { tones } from '@/components/app/tones'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Spinner } from '@/components/ui/spinner'
import { Switch } from '@/components/ui/switch'
import { useAuth } from '@/context/useAuth'
import { errorMessage, fieldErrors } from '@/lib/errors'
import { ROLES, type Role } from '@/lib/roles'
import { toast } from '@/lib/toast'
import { cn, formatDate } from '@/lib/utils'
import api from '@/services/api'

interface AdminUser {
  id: number
  name: string
  email: string
  role: Role
  is_active: boolean
  created_at: string
}

const helper = columnHelper<AdminUser>()
const roleTone: Record<Role, keyof typeof tones> = { admin: 'purple', hr: 'blue', marker: 'amber', viewer: 'muted' }

export default function Users() {
  const queryClient = useQueryClient()
  const { user: me } = useAuth()
  const [editing, setEditing] = useState<AdminUser | 'new' | null>(null)

  const query = useQuery({
    queryKey: ['users'],
    queryFn: async () => (await api.get<{ data: AdminUser[] }>('/users')).data.data,
  })

  const toggle = useMutation({
    mutationFn: (u: AdminUser) => api.put(`/users/${u.id}`, { is_active: !u.is_active }),
    onSuccess: (_, u) => {
      queryClient.invalidateQueries({ queryKey: ['users'] })
      toast.success(u.is_active ? `${u.name} deactivated` : `${u.name} reactivated`)
    },
    onError: (e) => toast.error(errorMessage(e)),
  })

  const columns = useMemo(
    () =>
      helper.columns([
        helper.accessor('name', {
          header: 'Name',
          meta: { mobile: 'title' },
          cell: (info) => (
            <div className="min-w-0">
              <div className="font-medium">
                {info.getValue()} {info.row.original.id === me?.id && <span className="text-xs text-muted-foreground">(you)</span>}
              </div>
              <div className="truncate text-xs text-muted-foreground">{info.row.original.email}</div>
            </div>
          ),
        }),
        helper.accessor('role', {
          header: 'Role',
          meta: { mobile: 'subtitle' },
          cell: (info) => (
            <span className={cn('inline-flex h-5 items-center rounded px-1.5 text-[0.7rem] font-semibold', tones[roleTone[info.getValue()]])}>
              {ROLES.find((r) => r.value === info.getValue())?.label}
            </span>
          ),
        }),
        helper.accessor('created_at', { header: 'Added', cell: (info) => formatDate(info.getValue()) }),
        helper.accessor('is_active', {
          header: 'Active',
          cell: (info) => (
            <span onClick={(e) => e.stopPropagation()}>
              <Switch
                size="sm"
                checked={info.getValue()}
                disabled={toggle.isPending || info.row.original.id === me?.id}
                onCheckedChange={() => toggle.mutate(info.row.original)}
                aria-label={info.getValue() ? 'Deactivate' : 'Reactivate'}
              />
            </span>
          ),
        }),
      ]),
    [me?.id, toggle],
  )

  const table = useTable({ features, columns, data: query.data ?? [], getRowId: (u) => String(u.id), initialState: { pagination: { pageIndex: 0, pageSize: 25 } } })

  return (
    <>
      <PageHeader title="Users" description="Who can sign in to the admin side, and what their role allows. Deactivated users can't sign in; their history stays in the audit log.">
        <Button size="sm" onClick={() => setEditing('new')}>
          <PlusIcon /> Add user
        </Button>
      </PageHeader>
      <div className="mb-4 grid gap-2 text-xs text-muted-foreground sm:grid-cols-2 lg:grid-cols-4">
        {ROLES.map((r) => (
          <div key={r.value} className="rounded-md border px-3 py-2">
            <div className="font-medium text-foreground">{r.label}</div>
            {r.description}
          </div>
        ))}
      </div>
      <ErrorAlert error={query.error} />
      {query.isPending ? <Loading /> : <DataTable table={table} onRowClick={(u) => setEditing(u)} pagination={false} />}
      {editing !== null && <UserDialog user={editing === 'new' ? null : editing} isMe={editing !== 'new' && editing.id === me?.id} onClose={() => setEditing(null)} />}
    </>
  )
}

function UserDialog({ user, isMe, onClose }: { user: AdminUser | null; isMe: boolean; onClose: () => void }) {
  const queryClient = useQueryClient()
  const [name, setName] = useState(user?.name ?? '')
  const [email, setEmail] = useState(user?.email ?? '')
  const [role, setRole] = useState<Role>(user?.role ?? 'hr')
  const [password, setPassword] = useState('')

  const save = useMutation({
    mutationFn: async () => {
      const body = { name, email, role, ...(password ? { password } : {}) }
      if (user) await api.put(`/users/${user.id}`, body)
      else await api.post('/users', body)
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['users'] })
      toast.success(user ? 'User saved' : 'User added')
      onClose()
    },
  })
  const errors = fieldErrors(save.error)

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{user ? `Edit ${user.name}` : 'Add user'}</DialogTitle>
          <DialogDescription>{user ? 'Leave the password blank to keep it.' : 'They sign in at /admin/login with this email and password.'}</DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            save.mutate()
          }}
        >
          <FieldGroup>
            <Field data-invalid={Boolean(errors.name)}>
              <FieldLabel htmlFor="u-name">Name</FieldLabel>
              <Input id="u-name" required value={name} onChange={(e) => setName(e.target.value)} />
            </Field>
            <Field data-invalid={Boolean(errors.email)}>
              <FieldLabel htmlFor="u-email">Email</FieldLabel>
              <Input id="u-email" type="email" required autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} />
              {errors.email && <FieldError>{errors.email[0]}</FieldError>}
            </Field>
            <Field>
              <FieldLabel htmlFor="u-role">Role</FieldLabel>
              <NativeSelect id="u-role" className="w-full" value={role} disabled={isMe} onChange={(e) => setRole(e.target.value as Role)}>
                {ROLES.map((r) => (
                  <NativeSelectOption key={r.value} value={r.value}>
                    {r.label} — {r.description}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
              {isMe && <FieldDescription>You can't change your own role.</FieldDescription>}
            </Field>
            <Field data-invalid={Boolean(errors.password)}>
              <FieldLabel htmlFor="u-password">{user ? 'New password (optional)' : 'Password'}</FieldLabel>
              <Input id="u-password" type="password" autoComplete="new-password" required={!user} minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} />
              {errors.password ? <FieldError>{errors.password[0]}</FieldError> : <FieldDescription>At least 8 characters.</FieldDescription>}
            </Field>
            {save.error && !Object.keys(errors).length && <FieldError>{errorMessage(save.error)}</FieldError>}
          </FieldGroup>
          <DialogFooter className="mt-4">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={save.isPending}>
              {save.isPending && <Spinner />} {user ? 'Save' : 'Add user'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
