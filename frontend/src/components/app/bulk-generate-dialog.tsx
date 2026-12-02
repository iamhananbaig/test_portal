import * as React from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { CheckCircleIcon, CopyIcon, DownloadSimpleIcon, WarningCircleIcon } from "@phosphor-icons/react"

import { ErrorAlert } from "@/components/app/shared"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select"
import { Spinner } from "@/components/ui/spinner"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { toast } from "@/lib/toast"
import type { Person, TestProfile } from "@/lib/types"
import { formatDateTime } from "@/lib/utils"
import api from "@/services/api"

interface BulkResult {
  candidate_id: number
  name: string
  employee_id: string | null
  test: { id: number; test_id: string; expires_at: string } | null
  error: string | null
}

/** Issue one test per selected person from a profile, then hand out the Test IDs (copy / CSV). */
export function BulkGenerateDialog({ people, onClose }: { people: Person[]; onClose: (done: boolean) => void }) {
  const queryClient = useQueryClient()
  const [profileId, setProfileId] = React.useState("")

  const profiles = useQuery({
    queryKey: ["test-profiles"],
    queryFn: async () => (await api.get<{ data: TestProfile[] }>("/test-profiles")).data.data,
  })

  const generate = useMutation({
    mutationFn: async () =>
      (
        await api.post<{ created: number; failed: number; results: BulkResult[] }>("/tests/generate-bulk", {
          test_profile_id: Number(profileId),
          candidate_ids: people.map((p) => p.id),
        })
      ).data,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["tests"] })
      queryClient.invalidateQueries({ queryKey: ["candidates"] })
      queryClient.invalidateQueries({ queryKey: ["dashboard-stats"] })
    },
  })

  const done = generate.data
  const created = done?.results.filter((r) => r.test) ?? []
  const profile = profiles.data?.find((p) => String(p.id) === profileId)

  const lines = (sep: string) =>
    [["Name", "Employee ID", "Test ID", "Start by"], ...created.map((r) => [r.name, r.employee_id ?? "", r.test!.test_id, formatDateTime(r.test!.expires_at)])]
      .map((row) => row.map((v) => (sep === "," && /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)).join(sep))
      .join("\n")

  const copyAll = async () => {
    try {
      await navigator.clipboard.writeText(lines("\t"))
      toast.success("Copied", "Paste into Excel or a message.")
    } catch {
      toast.error("Could not copy", "Download the CSV instead.")
    }
  }

  const downloadCsv = () => {
    const url = URL.createObjectURL(new Blob([lines(",")], { type: "text/csv" }))
    const link = document.createElement("a")
    link.href = url
    link.download = `test-ids-${profile?.name.replace(/\W+/g, "-").toLowerCase() ?? "bulk"}.csv`
    link.click()
    URL.revokeObjectURL(url)
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose(Boolean(done))}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{done ? `${done.created} test${done.created === 1 ? "" : "s"} created` : `Generate tests for ${people.length} people`}</DialogTitle>
          <DialogDescription>
            {done
              ? "Give each person their Test ID. Each must be started within an hour of now."
              : "Each person gets their own test with questions drawn at random from the profile."}
          </DialogDescription>
        </DialogHeader>

        {!done ? (
          <div className="grid gap-4">
            <Field>
              <FieldLabel htmlFor="bulk-profile">Profile</FieldLabel>
              <NativeSelect id="bulk-profile" className="w-full" value={profileId} onChange={(e) => setProfileId(e.target.value)}>
                <NativeSelectOption value="">Choose a profile…</NativeSelectOption>
                {(profiles.data ?? []).map((p) => (
                  <NativeSelectOption key={p.id} value={String(p.id)}>
                    {p.name} ({p.categories.reduce((s, c) => s + c.question_count, 0)} questions, {p.duration_minutes} min)
                  </NativeSelectOption>
                ))}
              </NativeSelect>
              <FieldDescription>Profiles are the templates under Question bank → Test profiles.</FieldDescription>
            </Field>
            <div className="max-h-48 overflow-auto rounded-md border p-2 text-sm">
              {people.map((p) => (
                <div key={p.id} className="flex justify-between gap-2 py-0.5">
                  <span className="truncate">{p.name}</span>
                  <span className="shrink-0 font-mono text-xs text-muted-foreground">{p.employee_id ?? p.phone ?? ""}</span>
                </div>
              ))}
            </div>
            <ErrorAlert error={generate.error} />
          </div>
        ) : (
          <div className="max-h-[50vh] overflow-auto rounded-md border">
            <Table sticky>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Employee ID</TableHead>
                  <TableHead>Test ID</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {done.results.map((r) => (
                  <TableRow key={r.candidate_id}>
                    <TableCell className="font-medium">{r.name}</TableCell>
                    <TableCell className="font-mono text-xs">{r.employee_id ?? "—"}</TableCell>
                    <TableCell className="font-mono text-xs font-semibold">{r.test?.test_id ?? "—"}</TableCell>
                    <TableCell>
                      {r.test ? (
                        <CheckCircleIcon className="size-4 text-emerald-600 dark:text-emerald-400" />
                      ) : (
                        <span className="flex items-center gap-1 text-xs text-destructive">
                          <WarningCircleIcon className="size-3.5" /> {r.error}
                        </span>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}

        <DialogFooter>
          {!done ? (
            <>
              <Button variant="outline" onClick={() => onClose(false)}>
                Cancel
              </Button>
              <Button disabled={!profileId || generate.isPending} onClick={() => generate.mutate()}>
                {generate.isPending && <Spinner />} Generate {people.length} tests
              </Button>
            </>
          ) : (
            <>
              <Button variant="outline" disabled={!created.length} onClick={copyAll}>
                <CopyIcon /> Copy all
              </Button>
              <Button variant="outline" disabled={!created.length} onClick={downloadCsv}>
                <DownloadSimpleIcon /> Download CSV
              </Button>
              <Button onClick={() => onClose(true)}>Done</Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
