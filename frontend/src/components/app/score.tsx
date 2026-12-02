import { cn, formatMarks, percent } from "@/lib/utils"

/** Score band colours: green ≥ 70%, amber ≥ 50%, red below. */
function bandClass(pct: number): string {
  if (pct >= 70) return "text-emerald-700 dark:text-emerald-400"
  if (pct >= 50) return "text-amber-700 dark:text-amber-400"
  return "text-destructive"
}

/** "7 / 10 · 70%" — obtained marks, total and the percentage coloured by band. */
export function Score({
  obtained,
  total,
  provisional,
  className,
}: {
  obtained: number | null | undefined
  total: number
  /** MCQ-only score while descriptive answers are still being marked. */
  provisional?: boolean
  className?: string
}) {
  if (obtained === null || obtained === undefined) {
    return <span className="text-muted-foreground">—</span>
  }
  const pct = percent(obtained, total)
  return (
    <span className={cn("inline-flex items-baseline gap-1.5 whitespace-nowrap tabular-nums", className)}>
      <span className="font-medium">
        {formatMarks(obtained)} / {formatMarks(total)}
      </span>
      {pct !== null && <span className={cn("text-xs font-semibold", bandClass(pct))}>{pct}%</span>}
      {provisional && <span className="text-[0.65rem] text-muted-foreground">(MCQ so far)</span>}
    </span>
  )
}
