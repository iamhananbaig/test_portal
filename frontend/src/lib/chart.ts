import { useLayoutEffect, useRef, useState } from 'react';

/** Series colours (dataviz reference palette slots 1–3, validated in light and dark in index.css). */
export const SERIES_COLORS = ['var(--series-1)', 'var(--series-2)', 'var(--series-3)'] as const;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "2026-07-01" → "Jul 26" */
export const monthLabel = (d: string) => `${MONTHS[Number(d.slice(5, 7)) - 1]} ${d.slice(2, 4)}`;

/** 125,400,000 → "125.4M" for axis ticks and bar labels. */
export function compact(n: number): string {
  const a = Math.abs(n);
  return a >= 1e9 ? `${+(n / 1e9).toFixed(1)}B` : a >= 1e6 ? `${+(n / 1e6).toFixed(1)}M` : a >= 1e3 ? `${+(n / 1e3).toFixed(0)}K` : String(Math.round(n));
}

/** A "nice" axis top for 0..max in `steps` equal steps (1, 2, 2.5, 5 × 10ⁿ per step). */
export function niceMax(max: number, steps = 4): number {
  if (max <= 0) return 1;
  const step = max / steps;
  const mag = 10 ** Math.floor(Math.log10(step));
  return [1, 2, 2.5, 5, 10].find((m) => m * mag >= step)! * mag * steps;
}

/** Width of an element, kept up to date (min 280). */
export function useWidth<T extends HTMLElement>(initial = 600) {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(initial);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(280, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
}

/** Days between two Y-m-d dates (for time scales). */
export const dayNumber = (d: string) => Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10))) / 86400000;
