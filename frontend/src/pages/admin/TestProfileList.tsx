import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTable } from '@tanstack/react-table'
import { DotsThreeIcon, PencilSimpleIcon, PlayIcon, PlusIcon, TrashIcon, WarningIcon } from '@phosphor-icons/react'

import { PageHeader } from '@/components/app/app-layout'
import { Can } from '@/components/app/can'
import { ConfirmDialog } from '@/components/app/confirm-dialog'
import { DataTable } from '@/components/app/data-table'
import { columnHelper, features } from '@/components/app/data-table-columns'
import { ErrorAlert, Loading } from '@/components/app/shared'
import { tones } from '@/components/app/tones'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { useCategories } from '@/hooks/use-categories'
import { errorMessage } from '@/lib/errors'
import { toast } from '@/lib/toast'
import type { Category, TestProfile } from '@/lib/types'
import { cn } from '@/lib/utils'
import api from '@/services/api'

const helper = columnHelper<TestProfile>()

/** Categories in the profile that can't supply enough active questions (generation would fail). */
function shortfalls(profile: TestProfile, categories: Category[]): string[] {
  return profile.categories.flatMap((pc) => {
    const cat = categories.find((c) => c.id === pc.category_id)
    if (!cat) return []
    if (!cat.is_active) return [`${cat.name} is inactive`]
    const available = cat.active_questions_count ?? Infinity
    return pc.question_count > available ? [`${cat.name}: needs ${pc.question_count}, has ${available}`] : []
  })
}

export default function TestProfileList() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const categories = useCategories()
  const [deleting, setDeleting] = useState<TestProfile | null>(null)

  const query = useQuery({
    queryKey: ['test-profiles'],
    queryFn: async () => (await api.get<{ data: TestProfile[] }>('/test-profiles')).data.data,
  })

  const remove = useMutation({
    mutationFn: (id: number) => api.delete(`/test-profiles/${id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['test-profiles'] })
      toast.success('Profile deleted')
    },
    onError: (e) => toast.error(errorMessage(e)),
  })

  const columns = useMemo(
    () =>
      helper.columns([
        helper.accessor('name', {
          header: 'Profile',
          meta: { mobile: 'title' },
          cell: (info) => {
            const problems = shortfalls(info.row.original, categories.data ?? [])
            return (
              <div className="min-w-0">
                <div className="font-medium">{info.getValue()}</div>
                {problems.length > 0 && (
                  <div className="mt-0.5 flex items-start gap-1 text-xs text-destructive" title={problems.join('\n')}>
                    <WarningIcon className="mt-0.5 size-3 shrink-0" />
                    <span>Can't generate: {problems.join('; ')}</span>
                  </div>
                )}
              </div>
            )
          },
        }),
        helper.accessor('categories', {
          header: 'Questions per category',
          enableSorting: false,
          cell: (info) => (
            <div className="flex flex-wrap gap-1">
              {info.getValue().map((c) => (
                <span key={c.id} className={cn('inline-flex h-5 items-center rounded px-1.5 text-[0.7rem] font-medium', tones.blue)}>
                  {c.category_name} · {c.question_count}
                </span>
              ))}
            </div>
          ),
        }),
        helper.accessor((p) => p.categories.reduce((s, c) => s + c.question_count, 0), {
          id: 'total',
          header: 'Questions',
          meta: { align: 'right' },
          cell: (info) => <span className="tabular-nums">{info.getValue()}</span>,
        }),
        helper.accessor('duration_minutes', {
          header: 'Duration',
          meta: { align: 'right', mobile: 'subtitle' },
          cell: (info) => <span className="tabular-nums">{info.getValue()} min</span>,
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
                  <DropdownMenuItem onClick={() => navigate(`/admin/tests/new?profile=${row.original.id}`)}>
                    <PlayIcon /> Create test from profile
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => navigate(`/admin/profiles/${row.original.id}/edit`)}>
                    <PencilSimpleIcon /> Edit
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem variant="destructive" onClick={() => setDeleting(row.original)}>
                    <TrashIcon /> Delete
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          ),
        }),
      ]),
    [categories.data, navigate],
  )

  const table = useTable({
    features,
    columns,
    data: query.data ?? [],
    getRowId: (p) => String(p.id),
    initialState: { pagination: { pageIndex: 0, pageSize: 25 } },
  })

  return (
    <>
      <PageHeader
        title="Test profiles"
        description="Reusable test templates: how many questions from each category, and the time allowed. Pick one when creating a test."
      >
        <Can perm="manage">
        <Button size="sm" nativeButton={false} render={<Link to="/admin/profiles/new" />}>
          <PlusIcon /> New profile
        </Button>
        </Can>
      </PageHeader>

      <ErrorAlert error={query.error} />
      {query.isPending ? (
        <Loading />
      ) : (
        <DataTable
          table={table}
          onRowClick={(p) => navigate(`/admin/profiles/${p.id}/edit`)}
          emptyMessage="No profiles yet — create one to make issuing tests a two-click job."
        />
      )}

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={`Delete ${deleting?.name ?? 'profile'}?`}
        description="Tests already created from it are not affected."
        confirmLabel="Delete"
        destructive
        onConfirm={() => deleting && remove.mutate(deleting.id)}
      />
    </>
  )
}
