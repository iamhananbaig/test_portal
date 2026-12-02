import * as React from "react"

import { ChartCard, ChartTooltip } from "@/components/app/chart-card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { SERIES_COLORS, useWidth } from "@/lib/chart"
import { formatMarks } from "@/lib/utils"

export interface DepartmentRow {
  department: string
  people: number
  tests: number
  average_percent: number | null
  pass_rate: number | null
}

const ROW = 30
const BAR = 18

/**
 * Average score by department: horizontal single-hue bars (≤24px, rounded data end, square at the
 * baseline), sorted high → low, values labelled at the bar end, hover for detail, Table toggle.
 */
export function DepartmentChart({ rows }: { rows: DepartmentRow[] }) {
  const [boxRef, width] = useWidth<HTMLDivElement>()
  const [asTable, setAsTable] = React.useState(false)
  const [hover, setHover] = React.useState<number | null>(null)

  const sorted = [...rows].filter((r) => r.average_percent !== null).sort((a, b) => (b.average_percent ?? 0) - (a.average_percent ?? 0))
  const labelW = Math.min(160, Math.max(80, width * 0.28))
  const valueW = 44
  const innerW = Math.max(40, width - labelW - valueW - 8)
  const height = sorted.length * ROW + 8
  const color = SERIES_COLORS[0]

  return (
    <ChartCard title="Average score by department" subtitle="Mean of each employee's average in the period" asTable={asTable} onToggleTable={() => setAsTable(!asTable)}>
      {asTable ? (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Department</TableHead>
              <TableHead className="text-right">Employees</TableHead>
              <TableHead className="text-right">Tests</TableHead>
              <TableHead className="text-right">Average</TableHead>
              <TableHead className="text-right">Pass rate</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={r.department}>
                <TableCell>{r.department}</TableCell>
                <TableCell className="text-right tabular-nums">{r.people}</TableCell>
                <TableCell className="text-right tabular-nums">{r.tests}</TableCell>
                <TableCell className="text-right tabular-nums">{r.average_percent !== null ? `${formatMarks(r.average_percent)}%` : "—"}</TableCell>
                <TableCell className="text-right tabular-nums">{r.pass_rate !== null ? `${formatMarks(r.pass_rate)}%` : "—"}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      ) : (
        <div ref={boxRef} className="relative" onMouseLeave={() => setHover(null)}>
          <svg width={width} height={height} role="img" aria-label={sorted.map((r) => `${r.department} ${formatMarks(r.average_percent ?? 0)}%`).join(", ")}>
            <line x1={labelW} x2={labelW} y1={0} y2={height} className="stroke-border" strokeWidth={1} />
            {sorted.map((r, i) => {
              const w = ((r.average_percent ?? 0) / 100) * innerW
              const top = i * ROW + (ROW - BAR) / 2
              const radius = Math.min(4, w / 2)
              // Square at the baseline (left), 4px rounded at the data end (right).
              const d = `M${labelW},${top} H${labelW + w - radius} Q${labelW + w},${top} ${labelW + w},${top + radius} V${top + BAR - radius} Q${labelW + w},${top + BAR} ${labelW + w - radius},${top + BAR} H${labelW} Z`
              return (
                <g key={r.department} onMouseEnter={() => setHover(i)}>
                  <rect x={0} y={i * ROW} width={width} height={ROW} fill="transparent" />
                  <text x={labelW - 8} y={top + BAR / 2} dy="0.32em" textAnchor="end" className="fill-foreground text-xs">
                    {r.department.length > 22 ? `${r.department.slice(0, 21)}…` : r.department}
                  </text>
                  {w > 0 && <path d={d} fill={color} opacity={hover === null || hover === i ? 1 : 0.55} />}
                  <text x={labelW + w + 6} y={top + BAR / 2} dy="0.32em" className="fill-foreground text-xs tabular-nums">
                    {formatMarks(r.average_percent ?? 0)}%
                  </text>
                </g>
              )
            })}
          </svg>
          {hover !== null && sorted[hover] && (
            <ChartTooltip left={labelW + 20} top={hover * ROW + ROW} width={width}>
              <div className="font-medium">{sorted[hover].department}</div>
              <div className="mt-1 grid grid-cols-[auto_auto] gap-x-3 tabular-nums">
                <span className="text-muted-foreground">Average</span>
                <span>{formatMarks(sorted[hover].average_percent ?? 0)}%</span>
                <span className="text-muted-foreground">Pass rate</span>
                <span>{sorted[hover].pass_rate !== null ? `${formatMarks(sorted[hover].pass_rate!)}%` : "No pass mark"}</span>
                <span className="text-muted-foreground">Employees</span>
                <span>{sorted[hover].people}</span>
                <span className="text-muted-foreground">Tests</span>
                <span>{sorted[hover].tests}</span>
              </div>
            </ChartTooltip>
          )}
        </div>
      )}
    </ChartCard>
  )
}
