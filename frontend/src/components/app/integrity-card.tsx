import { ArrowsInIcon, CopyIcon, EyeSlashIcon, ArrowClockwiseIcon, ClipboardTextIcon, ShieldCheckIcon, ShieldWarningIcon, AppWindowIcon } from "@phosphor-icons/react"

import { Stat } from "@/components/app/shared"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { cn, formatDateTime } from "@/lib/utils"

export interface Integrity {
  tab_switches: number
  window_switches: number
  time_away_seconds: number
  longest_away_seconds: number
  copies: number
  pastes: number
  reloads: number
  fullscreen_exits?: number
  events: { id: number; type: string; question_number: number | null; duration_seconds: number | null; occurred_at: string }[]
}

const LABELS: Record<string, { label: string; icon: React.ComponentType<{ className?: string }> }> = {
  tab_hidden: { label: "Left the test tab", icon: EyeSlashIcon },
  window_blur: { label: "Switched to another window", icon: AppWindowIcon },
  copy: { label: "Copied text", icon: CopyIcon },
  paste: { label: "Pasted text", icon: ClipboardTextIcon },
  page_reload: { label: "Reopened the test page", icon: ArrowClockwiseIcon },
  fullscreen_exit: { label: "Left full screen", icon: ArrowsInIcon },
}

function duration(seconds: number): string {
  if (seconds < 60) return `${seconds}s`
  const m = Math.floor(seconds / 60)
  const s = seconds % 60
  return s ? `${m}m ${s}s` : `${m} min`
}

/** What the candidate's browser reported during the test: tab/window switches, copy/paste, reloads. */
export function IntegrityCard({ integrity, live }: { integrity: Integrity; live?: boolean }) {
  const left = integrity.tab_switches + integrity.window_switches
  const flagged = left > 0 || integrity.pastes > 0
  const Icon = flagged ? ShieldWarningIcon : ShieldCheckIcon

  return (
    <Card className={cn("mb-4", flagged && "border-amber-500/40")}>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Icon className={cn("size-4", flagged ? "text-amber-600 dark:text-amber-400" : "text-emerald-600 dark:text-emerald-400")} />
          Test integrity
          <span className="text-xs font-normal text-muted-foreground">
            {flagged ? `left the test ${left} time${left === 1 ? "" : "s"}` : live ? "nothing recorded so far" : "stayed on the test page throughout"}
          </span>
        </CardTitle>
      </CardHeader>
      <CardContent className="grid gap-4">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          <Stat label="Tab switches" value={integrity.tab_switches} tone={integrity.tab_switches ? "warning" : undefined} />
          <Stat label="Window switches" value={integrity.window_switches} tone={integrity.window_switches ? "warning" : undefined} />
          <Stat
            label="Time away"
            value={duration(integrity.time_away_seconds)}
            hint={integrity.longest_away_seconds ? `longest ${duration(integrity.longest_away_seconds)}` : undefined}
            tone={integrity.time_away_seconds >= 60 ? "warning" : undefined}
          />
          <Stat label="Copy / paste" value={`${integrity.copies} / ${integrity.pastes}`} tone={integrity.pastes ? "warning" : undefined} />
          <Stat
            label="Page reopened"
            value={integrity.reloads}
            hint={integrity.fullscreen_exits ? `left full screen ${integrity.fullscreen_exits}×` : undefined}
            tone={integrity.fullscreen_exits ? "warning" : undefined}
          />
        </div>
        {integrity.events.length > 0 && (
          <details className="text-sm">
            <summary className="cursor-pointer text-xs font-medium text-muted-foreground hover:text-foreground">
              Timeline ({integrity.events.length} event{integrity.events.length === 1 ? "" : "s"})
            </summary>
            <ol className="mt-2 grid gap-1">
              {integrity.events.map((e) => {
                const meta = LABELS[e.type] ?? { label: e.type, icon: EyeSlashIcon }
                return (
                  <li key={e.id} className="flex items-center gap-2 text-xs">
                    <meta.icon className="size-3.5 shrink-0 text-muted-foreground" />
                    <span className="w-36 shrink-0 text-muted-foreground tabular-nums">{formatDateTime(e.occurred_at)}</span>
                    <span>{meta.label}</span>
                    {e.duration_seconds !== null && <span className="text-muted-foreground">for {duration(e.duration_seconds)}</span>}
                    {e.question_number !== null && <span className="text-muted-foreground">· on Q{e.question_number}</span>}
                  </li>
                )
              })}
            </ol>
          </details>
        )}
        <p className="text-xs text-muted-foreground">
          Reported by the candidate's browser — a signal to review, not proof. Short switches can be notifications or accidental clicks.
        </p>
      </CardContent>
    </Card>
  )
}
