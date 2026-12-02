import { Fragment } from "react"

import { cn, formatDateTime } from "@/lib/utils"

export interface AuditEntry {
  id: number
  user_id: number | null
  user_name: string | null
  action: string
  subject_type: string
  subject_id: number | null
  subject_label: string | null
  summary: string
  changes: Record<string, [unknown, unknown]> | null
  ip_address: string | null
  created_at: string
}

function show(value: unknown): string {
  if (value === null || value === undefined || value === "") return "—"
  if (Array.isArray(value)) return value.every((v) => typeof v !== "object") ? value.join(", ") : JSON.stringify(value)
  if (typeof value === "object") return JSON.stringify(value)
  if (typeof value === "number") return value.toLocaleString("en-US", { maximumFractionDigits: 6 })
  return String(value)
}

const tone: Record<string, string> = {
  deleted: "text-destructive",
  purged: "text-destructive",
  blocked: "text-amber-700 dark:text-amber-400",
  "sign-in failed": "text-amber-700 dark:text-amber-400",
  reopened: "text-amber-700 dark:text-amber-400",
}

export function ActionLabel({ action }: { action: string }) {
  return <span className={cn("text-xs font-medium capitalize", tone[action] ?? "text-muted-foreground")}>{action}</span>
}

/** Field-by-field old → new list, collapsed behind a summary when long. */
export function AuditChanges({ changes }: { changes: AuditEntry["changes"] }) {
  if (!changes) return null
  // field => [old, new]; anything else (older entries logged a plain value or {before, after}) shows as the new value
  const entries = Object.entries(changes).map(([field, value]): [string, [unknown, unknown]] =>
    [field, Array.isArray(value) && value.length === 2 ? [value[0], value[1]] : [null, value]])
  const body = (
    <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-xs">
      {entries.map(([field, [oldValue, newValue]]) => (
        <Fragment key={field}>
          <dt className="text-muted-foreground">{field.replace(/_/g, " ")}</dt>
          <dd className="min-w-0 break-words">
            {oldValue !== null && oldValue !== undefined && <span className="text-muted-foreground line-through">{show(oldValue)}</span>}
            {oldValue !== null && oldValue !== undefined && newValue !== null && newValue !== undefined && " → "}
            {newValue !== null && newValue !== undefined && <span>{show(newValue)}</span>}
          </dd>
        </Fragment>
      ))}
    </dl>
  )
  if (entries.length <= 3) return body
  return (
    <details className="text-xs">
      <summary className="cursor-pointer text-muted-foreground hover:text-foreground">{entries.length} fields</summary>
      {body}
    </details>
  )
}

/** Timeline of entries (newest first) (newest first). */
export function AuditTimeline({ entries }: { entries: AuditEntry[] }) {
  return (
    <ol className="divide-y rounded-lg border">
      {entries.map((e) => (
        <li key={e.id} className="grid gap-1 px-4 py-3 sm:grid-cols-[10rem_1fr]">
          <div className="text-xs text-muted-foreground">
            <div className="tabular-nums">{formatDateTime(e.created_at)}</div>
            <div>{e.user_name ?? "System"}</div>
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-baseline gap-x-2">
              <ActionLabel action={e.action} />
              <span className="text-sm">{e.summary}</span>
            </div>
            <AuditChanges changes={e.changes} />
          </div>
        </li>
      ))}
    </ol>
  )
}
