import * as React from "react"
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { MagnifyingGlassIcon } from "@phosphor-icons/react"

import { Score } from "@/components/app/score"
import { ErrorAlert, Loading, StatusBadge } from "@/components/app/shared"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { useDebounce } from "@/hooks/useDebounce"
import { toast } from "@/lib/toast"
import type { Person } from "@/lib/types"
import { formatDateTime } from "@/lib/utils"
import api from "@/services/api"

interface LinkableTest {
  id: number
  test_id: string
  candidate_name: string
  candidate_cnic: string | null
  status: string
  total_marks: number
  obtained_marks: number | null
  created_at: string
  cnic_matches: boolean
}

/**
 * Attach tests taken before this person had a record (typically their hiring test, issued with just a
 * name). Opens with tests whose name or CNIC matches; search finds any unlinked test.
 */
export function LinkTestsDialog({ person, onClose }: { person: Person; onClose: () => void }) {
  const queryClient = useQueryClient()
  const [input, setInput] = React.useState("")
  const search = useDebounce(input.trim(), 300)
  const [picked, setPicked] = React.useState<Set<number>>(new Set())

  const query = useQuery({
    queryKey: ["linkable-tests", person.id, search],
    queryFn: async () =>
      (await api.get<{ data: LinkableTest[] }>(`/candidates/${person.id}/linkable-tests`, { params: { search: search || undefined } })).data.data,
    placeholderData: keepPreviousData,
  })

  const link = useMutation({
    mutationFn: async () => (await api.post<{ linked: number }>(`/candidates/${person.id}/tests/link`, { test_ids: [...picked] })).data,
    onSuccess: (r) => {
      queryClient.invalidateQueries({ queryKey: ["candidate", String(person.id)] })
      queryClient.invalidateQueries({ queryKey: ["tests"] })
      queryClient.invalidateQueries({ queryKey: ["report"] })
      toast.success(`${r.linked} test${r.linked === 1 ? "" : "s"} linked to ${person.name}`)
      onClose()
    },
  })

  const toggle = (id: number, on: boolean) =>
    setPicked((prev) => {
      const next = new Set(prev)
      if (on) next.add(id)
      else next.delete(id)
      return next
    })

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Link past tests to {person.name}</DialogTitle>
          <DialogDescription>
            Tests issued before {person.name} had a record (e.g. the hiring test) aren't attached to anyone. Linked tests show on their page and count in reports
            once they have an employee ID.
          </DialogDescription>
        </DialogHeader>
        <div className="relative">
          <MagnifyingGlassIcon className="absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input className="pl-7" autoFocus placeholder="Search unlinked tests by name, CNIC or Test ID" value={input} onChange={(e) => setInput(e.target.value)} />
        </div>
        <ErrorAlert error={query.error ?? link.error} />
        {query.isPending ? (
          <Loading />
        ) : !query.data?.length ? (
          <p className="rounded-md border py-8 text-center text-sm text-muted-foreground">
            {search ? "No unlinked test matches." : `No unlinked tests under the name “${person.name}”${person.cnic ? " or their CNIC" : ""}. Try searching.`}
          </p>
        ) : (
          <ul className="max-h-[45vh] divide-y overflow-auto rounded-md border">
            {query.data.map((t) => (
              <li key={t.id}>
                <label className="flex cursor-pointer items-center gap-3 px-3 py-2 text-sm hover:bg-muted/40">
                  <Checkbox checked={picked.has(t.id)} onCheckedChange={(on) => toggle(t.id, on === true)} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2">
                      <span className="font-medium">{t.candidate_name}</span>
                      <span className="font-mono text-xs text-muted-foreground">{t.test_id}</span>
                      {t.cnic_matches && <span className="text-[0.65rem] font-medium text-emerald-700 dark:text-emerald-400">CNIC matches</span>}
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      {formatDateTime(t.created_at)}
                      {t.candidate_cnic ? ` · ${t.candidate_cnic}` : ""}
                    </span>
                  </span>
                  <Score obtained={t.obtained_marks} total={t.total_marks} />
                  <StatusBadge status={t.status} />
                </label>
              </li>
            ))}
          </ul>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={!picked.size || link.isPending} onClick={() => link.mutate()}>
            {link.isPending && <Spinner />} Link {picked.size || ""} test{picked.size === 1 ? "" : "s"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
