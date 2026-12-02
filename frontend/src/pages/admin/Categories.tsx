import { useMemo, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTable } from '@tanstack/react-table'
import { DotsThreeIcon, PencilSimpleIcon, PlusIcon } from '@phosphor-icons/react'
import { Link } from 'react-router'

import { PageHeader } from '@/components/app/app-layout'
import { Can } from '@/components/app/can'
import { DataTable } from '@/components/app/data-table'
import { columnHelper, features } from '@/components/app/data-table-columns'
import { ErrorAlert, Loading } from '@/components/app/shared'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'
import { Switch } from '@/components/ui/switch'
import { useCategories } from '@/hooks/use-categories'
import { errorMessage, fieldErrors } from '@/lib/errors'
import { toast } from '@/lib/toast'
import type { Category } from '@/lib/types'
import api from '@/services/api'
import { useCan } from '@/hooks/use-can'

const helper = columnHelper<Category>()

export default function Categories() {
  const queryClient = useQueryClient()
  const can = useCan()
  const query = useCategories()
  const [editing, setEditing] = useState<Category | 'new' | null>(null)

  const toggle = useMutation({
    mutationFn: (c: Category) => api.put(`/categories/${c.id}/status`),
    onSuccess: (_, c) => {
      queryClient.invalidateQueries({ queryKey: ['categories'] })
      toast.success(`${c.name} ${c.is_active ? 'deactivated' : 'activated'}`)
    },
    onError: (e) => toast.error(errorMessage(e)),
  })

  const columns = useMemo(
    () =>
      helper.columns([
        helper.accessor('name', {
          header: 'Name',
          meta: { mobile: 'title' },
          cell: (info) => <span className="font-medium">{info.getValue()}</span>,
        }),
        helper.accessor('questions_count', {
          header: 'Questions',
          meta: { align: 'right' },
          cell: (info) => (
            <Link
              to={`/admin/questions?category_id=${info.row.original.id}`}
              className="tabular-nums hover:text-primary hover:underline"
              onClick={(e) => e.stopPropagation()}
            >
              {info.getValue() ?? 0}
            </Link>
          ),
        }),
        helper.accessor('is_active', {
          header: 'Active',
          meta: { mobile: 'subtitle' },
          cell: (info) => (
            <span onClick={(e) => e.stopPropagation()} className="inline-flex items-center gap-2">
              <Switch
                size="sm"
                checked={info.getValue()}
                disabled={toggle.isPending || !can('manage')}
                onCheckedChange={() => toggle.mutate(info.row.original)}
                aria-label={`${info.getValue() ? 'Deactivate' : 'Activate'} ${info.row.original.name}`}
              />
              <span className="text-xs text-muted-foreground">
                {info.getValue() ? 'Used in new tests' : 'Hidden from new tests'}
              </span>
            </span>
          ),
        }),
        helper.display({
          id: 'actions',
          meta: { align: 'right', mobile: 'hide', className: 'w-10' },
          cell: ({ row }) => (
            <div onClick={(e) => e.stopPropagation()}>
              <DropdownMenu>
                <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label={`Actions for ${row.original.name}`} />}>
                  <DotsThreeIcon weight="bold" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onClick={() => setEditing(row.original)}>
                    <PencilSimpleIcon /> Rename
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          ),
        }),
      ]),
    [toggle, can],
  )

  const table = useTable({
    features,
    columns,
    data: query.data ?? [],
    getRowId: (c) => String(c.id),
    initialState: { pagination: { pageIndex: 0, pageSize: 25 }, sorting: [{ id: 'name', desc: false }] },
  })

  return (
    <>
      <PageHeader
        title="Categories"
        description="Groups of questions (IQ, Accounting, …). Tests and profiles pick a number of questions from each. Inactive categories stay on old tests but can't be used for new ones."
      >
        <Can perm="manage">
        <Button size="sm" onClick={() => setEditing('new')}>
          <PlusIcon /> Add category
        </Button>
        </Can>
      </PageHeader>

      <ErrorAlert error={query.error} />
      {query.isPending ? (
        <Loading />
      ) : (
        <DataTable
          table={table}
          onRowClick={(c) => setEditing(c)}
          emptyMessage="No categories yet — add one with “Add category”."
        />
      )}

      {editing !== null && (
        <CategoryDialog category={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />
      )}
    </>
  )
}

function CategoryDialog({ category, onClose }: { category: Category | null; onClose: () => void }) {
  const queryClient = useQueryClient()
  const [name, setName] = useState(category?.name ?? '')

  const save = useMutation({
    mutationFn: () => (category ? api.put(`/categories/${category.id}`, { name }) : api.post('/categories', { name })),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['categories'] })
      toast.success(category ? 'Category renamed' : 'Category added')
      onClose()
    },
  })

  const error = fieldErrors(save.error).name?.[0] ?? (save.error && !fieldErrors(save.error).name ? errorMessage(save.error) : undefined)

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{category ? `Rename ${category.name}` : 'New category'}</DialogTitle>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            save.mutate()
          }}
        >
          <FieldGroup>
            <Field data-invalid={Boolean(error)}>
              <FieldLabel htmlFor="category-name">Name</FieldLabel>
              <Input
                id="category-name"
                required
                autoFocus
                maxLength={255}
                placeholder="e.g. Accounting"
                aria-invalid={Boolean(error)}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
              {error && <FieldError>{error}</FieldError>}
            </Field>
          </FieldGroup>
          <DialogFooter className="mt-4">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={save.isPending || !name.trim()}>
              {save.isPending && <Spinner />} {category ? 'Save' : 'Add category'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
