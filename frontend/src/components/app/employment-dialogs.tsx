import * as React from "react"
import { useMutation, useQueryClient } from "@tanstack/react-query"

import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { usePeopleMeta } from "@/hooks/use-people-meta"
import { errorMessage, fieldErrors } from "@/lib/errors"
import { toast } from "@/lib/toast"
import { LEAVING_REASONS, type LeavingReason, type Person } from "@/lib/types"
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select"
import { Textarea } from "@/components/ui/textarea"
import { formatCnic } from "@/lib/utils"
import api from "@/services/api"

const today = () => new Date().toISOString().slice(0, 10)

function useInvalidatePerson(id: number) {
  const queryClient = useQueryClient()
  return () => {
    queryClient.invalidateQueries({ queryKey: ["candidate", String(id)] })
    queryClient.invalidateQueries({ queryKey: ["candidates"] })
    queryClient.invalidateQueries({ queryKey: ["report"] })
  }
}

/**
 * "Mark as hired" (candidate → probation) or "Confirm employment" (probation → confirmed). Both can set
 * the employee ID; on confirmation it usually replaces the probation ID, and the old one goes to history.
 */
export function EmploymentDialog({ person, mode, onClose }: { person: Person; mode: "hire" | "confirm"; onClose: () => void }) {
  const invalidate = useInvalidatePerson(person.id)
  const meta = usePeopleMeta()
  const [date, setDate] = React.useState(today())
  const [employeeId, setEmployeeId] = React.useState(person.employee_id ?? "")
  const [department, setDepartment] = React.useState(person.department ?? "")
  const [designation, setDesignation] = React.useState(person.designation ?? "")
  const [cnic, setCnic] = React.useState(person.cnic ?? "")

  const save = useMutation({
    mutationFn: () =>
      api.post(`/candidates/${person.id}/${mode}`, {
        [mode === "hire" ? "hired_on" : "confirmed_on"]: date,
        employee_id: employeeId,
        department,
        designation,
        cnic,
      }),
    onSuccess: () => {
      invalidate()
      toast.success(mode === "hire" ? `${person.name} marked as hired` : `${person.name} confirmed`)
      onClose()
    },
  })

  const errors = fieldErrors(save.error)
  const idChanges = Boolean(person.employee_id) && employeeId.trim() !== person.employee_id
  const rehire = person.employment_status === "left"

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {mode === "confirm" ? `Confirm ${person.name}'s employment` : rehire ? `Rehire ${person.name}` : `Mark ${person.name} as hired`}
          </DialogTitle>
          <DialogDescription>
            {mode === "hire" && rehire
              ? "Starts a new probation. Their earlier tests and ID history stay on record."
              : mode === "hire"
              ? "Moves them to probation. Add whatever details you have now — everything can be filled in later."
              : "Ends probation. Enter the permanent employee ID if it changes; the probation ID is kept in the history."}
          </DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            save.mutate()
          }}
        >
          <FieldGroup>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field data-invalid={Boolean(errors.hired_on || errors.confirmed_on)}>
                <FieldLabel htmlFor="emp-date">{mode === "hire" ? "Joined on" : "Confirmed on"}</FieldLabel>
                <Input id="emp-date" type="date" required value={date} onChange={(e) => setDate(e.target.value)} />
              </Field>
              <Field data-invalid={Boolean(errors.employee_id)}>
                <FieldLabel htmlFor="emp-id">{mode === "hire" ? "Employee ID (optional)" : "Permanent employee ID"}</FieldLabel>
                <Input id="emp-id" className="font-mono" placeholder={mode === "hire" ? "e.g. PRB-104" : "e.g. EMP-1042"} value={employeeId} onChange={(e) => setEmployeeId(e.target.value)} />
                {errors.employee_id ? (
                  <FieldError>{errors.employee_id[0]}</FieldError>
                ) : idChanges ? (
                  <FieldDescription>{person.employee_id} will move to the ID history.</FieldDescription>
                ) : null}
              </Field>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="emp-dept">Department</FieldLabel>
                <Input id="emp-dept" list="emp-dept-options" value={department} onChange={(e) => setDepartment(e.target.value)} />
                <datalist id="emp-dept-options">{meta.data?.departments.map((d) => <option key={d} value={d} />)}</datalist>
              </Field>
              <Field>
                <FieldLabel htmlFor="emp-desig">Designation</FieldLabel>
                <Input id="emp-desig" list="emp-desig-options" value={designation} onChange={(e) => setDesignation(e.target.value)} />
                <datalist id="emp-desig-options">{meta.data?.designations.map((d) => <option key={d} value={d} />)}</datalist>
              </Field>
            </div>
            <Field data-invalid={Boolean(errors.cnic)}>
              <FieldLabel htmlFor="emp-cnic">CNIC</FieldLabel>
              <Input id="emp-cnic" inputMode="numeric" className="font-mono sm:max-w-56" placeholder="35202-1234567-1" value={cnic} onChange={(e) => setCnic(formatCnic(e.target.value))} />
              {errors.cnic && <FieldError>{errors.cnic[0]}</FieldError>}
            </Field>
            {save.error && !Object.keys(errors).length && <FieldError>{errorMessage(save.error)}</FieldError>}
          </FieldGroup>
          <DialogFooter className="mt-4">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={save.isPending || !date}>
              {save.isPending && <Spinner />} {mode === "confirm" ? "Confirm employment" : rehire ? "Rehire" : "Mark as hired"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** Change the employee ID on its own (correction, re-numbering). The reason goes into the ID history. */
export function ChangeEmployeeIdDialog({ person, onClose }: { person: Person; onClose: () => void }) {
  const invalidate = useInvalidatePerson(person.id)
  const [employeeId, setEmployeeId] = React.useState(person.employee_id ?? "")
  const [reason, setReason] = React.useState("")

  const save = useMutation({
    mutationFn: () => api.put(`/candidates/${person.id}/employee-id`, { employee_id: employeeId.trim() || null, reason }),
    onSuccess: () => {
      invalidate()
      toast.success("Employee ID changed")
      onClose()
    },
  })
  const errors = fieldErrors(save.error)
  const unchanged = (person.employee_id ?? "") === employeeId.trim()

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Change employee ID</DialogTitle>
          <DialogDescription>
            {person.employee_id ? `${person.employee_id} stays in the history and still finds ${person.name} in searches.` : `${person.name} has no employee ID yet.`}
          </DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            save.mutate()
          }}
        >
          <FieldGroup>
            <Field data-invalid={Boolean(errors.employee_id)}>
              <FieldLabel htmlFor="new-emp-id">New employee ID</FieldLabel>
              <Input id="new-emp-id" autoFocus className="font-mono" value={employeeId} onChange={(e) => setEmployeeId(e.target.value)} />
              {errors.employee_id ? <FieldError>{errors.employee_id[0]}</FieldError> : <FieldDescription>Leave blank to remove it.</FieldDescription>}
            </Field>
            <Field data-invalid={Boolean(errors.reason)}>
              <FieldLabel htmlFor="emp-reason">Reason</FieldLabel>
              <Input id="emp-reason" required placeholder="e.g. Permanent ID after probation" value={reason} onChange={(e) => setReason(e.target.value)} />
            </Field>
            {save.error && !Object.keys(errors).length && <FieldError>{errorMessage(save.error)}</FieldError>}
          </FieldGroup>
          <DialogFooter className="mt-4">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={save.isPending || unchanged || !reason.trim()}>
              {save.isPending && <Spinner />} Change ID
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** Probation/confirmed → left. Keeps the employee ID and all tests; reports still cover the time they worked. */
export function LeaveDialog({ person, onClose }: { person: Person; onClose: () => void }) {
  const invalidate = useInvalidatePerson(person.id)
  const [date, setDate] = React.useState(today())
  const [reason, setReason] = React.useState<LeavingReason>("resigned")
  const [remarks, setRemarks] = React.useState("")

  const save = useMutation({
    mutationFn: () => api.post(`/candidates/${person.id}/leave`, { left_on: date, leaving_reason: reason, leaving_remarks: remarks.trim() || null }),
    onSuccess: () => {
      invalidate()
      toast.success(`${person.name} marked as left`)
      onClose()
    },
  })

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{person.name} is leaving</DialogTitle>
          <DialogDescription>
            Their record, employee ID{person.employee_id ? ` (${person.employee_id})` : ""} and test history are kept. Filter by “Left the company” to find them later.
          </DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            save.mutate()
          }}
        >
          <FieldGroup>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="left-on">Last working day</FieldLabel>
                <Input id="left-on" type="date" required value={date} onChange={(e) => setDate(e.target.value)} />
              </Field>
              <Field>
                <FieldLabel htmlFor="left-reason">Reason</FieldLabel>
                <NativeSelect id="left-reason" className="w-full" value={reason} onChange={(e) => setReason(e.target.value as LeavingReason)}>
                  {LEAVING_REASONS.map((r) => (
                    <NativeSelectOption key={r.value} value={r.value}>
                      {r.label}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </Field>
            </div>
            <Field>
              <FieldLabel htmlFor="left-remarks">Remarks (optional)</FieldLabel>
              <Textarea id="left-remarks" rows={2} maxLength={500} value={remarks} onChange={(e) => setRemarks(e.target.value)} />
            </Field>
            {save.error && <FieldError>{errorMessage(save.error)}</FieldError>}
          </FieldGroup>
          <DialogFooter className="mt-4">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="destructive" disabled={save.isPending || !date}>
              {save.isPending && <Spinner />} Mark as left
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
