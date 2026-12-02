export { cn } from "cn"

const monthsShort = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** ISO date / datetime → "01-Jul-2026" (same display format as the other finance apps). */
export function formatDate(value: string | null | undefined): string {
  if (!value) return '-'
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return value
  return `${String(d.getDate()).padStart(2, '0')}-${monthsShort[d.getMonth()]}-${d.getFullYear()}`
}

/** ISO datetime → "01-Jul-2026, 2:05 PM" in the viewer's local time. */
export function formatDateTime(value: string | null | undefined): string {
  if (!value) return '-'
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return value
  const hours = d.getHours() % 12 || 12
  const ampm = d.getHours() >= 12 ? 'PM' : 'AM'
  return `${formatDate(value)}, ${hours}:${String(d.getMinutes()).padStart(2, '0')} ${ampm}`
}

/** 12.5 → "12.5", 10 → "10" (marks never need trailing zeros). */
export function formatMarks(value: number | string | null | undefined): string {
  const n = typeof value === 'string' ? parseFloat(value) : (value ?? 0)
  return Number.isFinite(n) ? String(Math.round(n * 100) / 100) : '0'
}

/** Score as a whole percentage of the total, or null when there is no total. */
export function percent(obtained: number | string | null | undefined, total: number | string | null | undefined): number | null {
  const o = Number(obtained ?? 0)
  const t = Number(total ?? 0)
  return t > 0 ? Math.round((o / t) * 100) : null
}

/** Typed digits → "35202-1234567-1" (Pakistani CNIC layout), capped at 13 digits. */
export function formatCnic(input: string): string {
  const d = input.replace(/\D/g, '').slice(0, 13)
  if (d.length <= 5) return d
  if (d.length <= 12) return `${d.slice(0, 5)}-${d.slice(5)}`
  return `${d.slice(0, 5)}-${d.slice(5, 12)}-${d.slice(12)}`
}

/** Date → value for <input type="datetime-local"> in local time ("2026-12-05T17:30"). */
export function toLocalInput(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}
