import type { ReactNode, Ref } from 'react';

import { cn } from '@/lib/utils';

export interface LegendItem { label: string; color: string; shape?: 'line' | 'box' | 'dot' }

/** Card around a chart: title, legend, a Chart/Table toggle and the body (measured through `boxRef`). */
export function ChartCard({ title, subtitle, legend, asTable, onToggleTable, boxRef, className, children }: {
  title: string;
  subtitle?: ReactNode;
  legend?: LegendItem[];
  asTable?: boolean;
  /** Shows the Chart / Table toggle */
  onToggleTable?: () => void;
  boxRef?: Ref<HTMLElement>;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section ref={boxRef} className={cn('min-w-0 rounded-lg border bg-card p-4', className)}>
      <div className="mb-2 flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold">{title}</h2>
          {subtitle && <p className="text-xs text-muted-foreground">{subtitle}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
          {legend?.map((s) => (
            <span key={s.label} className="inline-flex items-center gap-1.5">
              <span
                className={cn('inline-block', s.shape === 'box' ? 'size-2.5 rounded-[3px]' : s.shape === 'dot' ? 'size-2.5 rounded-full' : 'h-0.5 w-4 rounded-full')}
                style={{ background: s.color }}
              />
              {s.label}
            </span>
          ))}
          {onToggleTable && (
            <button type="button" className="rounded border px-1.5 py-0.5 hover:text-foreground" onClick={onToggleTable} aria-pressed={asTable}>
              {asTable ? 'Chart' : 'Table'}
            </button>
          )}
        </div>
      </div>
      {children}
    </section>
  );
}

/** Floating tooltip box positioned inside a relative chart container. */
export function ChartTooltip({ left, top = 4, width, children }: { left: number; top?: number; width: number; children: ReactNode }) {
  return (
    <div className="pointer-events-none absolute z-10 min-w-44 rounded-md border bg-popover px-2.5 py-2 text-xs shadow-md"
      style={{ left: Math.min(Math.max(0, left), width - 200), top }}>
      {children}
    </div>
  );
}
