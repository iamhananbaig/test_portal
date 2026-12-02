import * as React from "react"

import { ChartCard, ChartTooltip } from "@/components/app/chart-card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { SERIES_COLORS, useWidth } from "@/lib/chart"
import { formatDate, formatMarks } from "@/lib/utils"

export interface TrendPoint {
  id: number
  test_id: string
  date: string
  percent: number
  pass_percent: number | null
}

const HEIGHT = 200
const PAD = { top: 12, right: 16, bottom: 28, left: 36 }

/**
 * One person's score over time: a single 2px line (no legend — the title names it), 8px dots with a
 * surface ring, a solid hairline at the pass mark when the tests have one, and a hover tooltip.
 * The Table toggle gives the same data as rows.
 */
export function ScoreTrendChart({ points, onOpen }: { points: TrendPoint[]; onOpen?: (id: number) => void }) {
  const [boxRef, width] = useWidth<HTMLDivElement>()
  const [asTable, setAsTable] = React.useState(false)
  const [hover, setHover] = React.useState<number | null>(null)

  const sorted = [...points].sort((a, b) => a.date.localeCompare(b.date))
  const innerW = width - PAD.left - PAD.right
  const innerH = HEIGHT - PAD.top - PAD.bottom
  const times = sorted.map((p) => new Date(p.date).getTime())
  const t0 = Math.min(...times)
  const t1 = Math.max(...times)
  const x = (t: number) => PAD.left + (t1 === t0 ? innerW / 2 : ((t - t0) / (t1 - t0)) * innerW)
  const y = (pct: number) => PAD.top + innerH - (Math.max(0, Math.min(100, pct)) / 100) * innerH
  const passMarks = [...new Set(sorted.map((p) => p.pass_percent).filter((p): p is number => p !== null))]
  const passMark = passMarks.length === 1 ? passMarks[0] : null
  const color = SERIES_COLORS[0]
  const path = sorted.map((p, i) => `${i ? "L" : "M"}${x(times[i]).toFixed(1)},${y(p.percent).toFixed(1)}`).join(" ")
  const hovered = hover !== null ? sorted[hover] : null

  return (
    <ChartCard
      title="Score over time"
      subtitle={`${sorted.length} graded test${sorted.length === 1 ? "" : "s"}${passMark !== null ? ` · pass mark ${formatMarks(passMark)}%` : ""}`}
      asTable={asTable}
      onToggleTable={() => setAsTable(!asTable)}
    >
      {asTable ? (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Date</TableHead>
              <TableHead>Test</TableHead>
              <TableHead className="text-right">Score</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {sorted.map((p) => (
              <TableRow key={p.id}>
                <TableCell>{formatDate(p.date)}</TableCell>
                <TableCell className="font-mono text-xs">{p.test_id}</TableCell>
                <TableCell className="text-right tabular-nums">{formatMarks(p.percent)}%</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      ) : (
        <div ref={boxRef} className="relative" onMouseLeave={() => setHover(null)}>
          <svg width={width} height={HEIGHT} role="img" aria-label={`Score over time: ${sorted.map((p) => `${formatDate(p.date)} ${formatMarks(p.percent)}%`).join(", ")}`}>
            {[0, 25, 50, 75, 100].map((tick) => (
              <g key={tick}>
                <line x1={PAD.left} x2={width - PAD.right} y1={y(tick)} y2={y(tick)} className="stroke-border" strokeWidth={1} />
                <text x={PAD.left - 6} y={y(tick)} dy="0.32em" textAnchor="end" className="fill-muted-foreground text-[10px] tabular-nums">
                  {tick}%
                </text>
              </g>
            ))}
            {passMark !== null && (
              <g>
                <line x1={PAD.left} x2={width - PAD.right} y1={y(passMark)} y2={y(passMark)} className="stroke-foreground/50" strokeWidth={1} />
                <text x={width - PAD.right} y={y(passMark) - 4} textAnchor="end" className="fill-muted-foreground text-[10px]">
                  Pass {formatMarks(passMark)}%
                </text>
              </g>
            )}
            {sorted.length > 1 && <path d={path} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />}
            {sorted.map((p, i) => (
              <g key={p.id}>
                {/* Big invisible hit target, then the ringed dot. */}
                <circle
                  cx={x(times[i])}
                  cy={y(p.percent)}
                  r={12}
                  fill="transparent"
                  className={onOpen ? "cursor-pointer" : undefined}
                  onMouseEnter={() => setHover(i)}
                  onFocus={() => setHover(i)}
                  onClick={() => onOpen?.(p.id)}
                  tabIndex={0}
                  aria-label={`${formatDate(p.date)}: ${formatMarks(p.percent)}%`}
                />
                <circle cx={x(times[i])} cy={y(p.percent)} r={hover === i ? 5 : 4} fill={color} className="pointer-events-none stroke-card" strokeWidth={2} />
              </g>
            ))}
            {sorted.length > 0 && (
              <>
                <text x={x(times[0])} y={HEIGHT - 8} textAnchor={sorted.length === 1 ? "middle" : "start"} className="fill-muted-foreground text-[10px]">
                  {formatDate(sorted[0].date)}
                </text>
                {sorted.length > 1 && (
                  <text x={x(times[times.length - 1])} y={HEIGHT - 8} textAnchor="end" className="fill-muted-foreground text-[10px]">
                    {formatDate(sorted[sorted.length - 1].date)}
                  </text>
                )}
              </>
            )}
          </svg>
          {hovered && (
            <ChartTooltip left={x(new Date(hovered.date).getTime()) - 90} width={width}>
              <div className="font-medium">{formatDate(hovered.date)}</div>
              <div className="font-mono text-muted-foreground">{hovered.test_id}</div>
              <div className="mt-1 tabular-nums">
                {formatMarks(hovered.percent)}%
                {hovered.pass_percent !== null && (
                  <span className="text-muted-foreground"> · {hovered.percent >= hovered.pass_percent ? "passed" : "below"} the {formatMarks(hovered.pass_percent)}% mark</span>
                )}
              </div>
            </ChartTooltip>
          )}
        </div>
      )}
    </ChartCard>
  )
}
