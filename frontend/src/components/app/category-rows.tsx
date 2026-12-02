import { PlusIcon, TrashIcon, WarningIcon } from "@phosphor-icons/react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select"
import type { CategoryRow } from "@/lib/category-rows"
import type { Category } from "@/lib/types"
import { cn } from "@/lib/utils"

/**
 * "N questions from category X" rows, shared by test profiles and manual test creation. Each row shows
 * how many active questions the category has, so an impossible test is caught before generating it.
 */
export function CategoryRowsEditor({
  rows,
  onChange,
  categories,
  disabled,
}: {
  rows: CategoryRow[]
  onChange: (rows: CategoryRow[]) => void
  categories: Category[]
  disabled?: boolean
}) {
  const active = categories.filter((c) => c.is_active)
  const update = (index: number, patch: Partial<CategoryRow>) =>
    onChange(rows.map((row, i) => (i === index ? { ...row, ...patch } : row)))
  const total = rows.reduce((sum, row) => sum + (Number(row.count) || 0), 0)
  const canAdd = !disabled && rows.length < active.length

  return (
    <div className="grid gap-2">
      <div className="hidden grid-cols-[1fr_7rem_2rem] gap-2 text-xs font-medium text-muted-foreground sm:grid">
        <span>Category</span>
        <span>Questions</span>
        <span />
      </div>
      {rows.map((row, index) => {
        const used = new Set(rows.filter((_, i) => i !== index).map((r) => r.category_id))
        const cat = categories.find((c) => String(c.id) === row.category_id)
        const available = cat?.active_questions_count
        const tooMany = available !== undefined && Number(row.count) > available
        return (
          <div key={index} className="grid grid-cols-[1fr_7rem_2rem] items-start gap-2">
            <div>
              <NativeSelect
                className="w-full"
                aria-label={`Category for row ${index + 1}`}
                value={row.category_id}
                disabled={disabled}
                onChange={(e) => update(index, { category_id: e.target.value })}
              >
                <NativeSelectOption value="">Choose a category…</NativeSelectOption>
                {active
                  .filter((c) => !used.has(String(c.id)) || String(c.id) === row.category_id)
                  .map((c) => (
                    <NativeSelectOption key={c.id} value={String(c.id)}>
                      {c.name} ({c.active_questions_count ?? "?"} active)
                    </NativeSelectOption>
                  ))}
              </NativeSelect>
              {cat && !cat.is_active && (
                <p className="mt-1 text-xs text-destructive">{cat.name} is inactive — pick another category.</p>
              )}
            </div>
            <div>
              <Input
                type="number"
                min={1}
                step={1}
                aria-label={`Number of questions for row ${index + 1}`}
                aria-invalid={tooMany}
                value={row.count}
                disabled={disabled}
                onChange={(e) => update(index, { count: e.target.value })}
              />
              {available !== undefined && (
                <p className={cn("mt-1 text-xs", tooMany ? "flex items-center gap-1 text-destructive" : "text-muted-foreground")}>
                  {tooMany && <WarningIcon className="size-3" />}
                  of {available}
                </p>
              )}
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={`Remove row ${index + 1}`}
              disabled={disabled || rows.length === 1}
              onClick={() => onChange(rows.filter((_, i) => i !== index))}
            >
              <TrashIcon />
            </Button>
          </div>
        )
      })}
      <div className="flex items-center justify-between gap-2">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={!canAdd}
          onClick={() => onChange([...rows, { category_id: "", count: "" }])}
        >
          <PlusIcon /> Add category
        </Button>
        <span className="text-xs text-muted-foreground tabular-nums">
          {total} question{total === 1 ? "" : "s"} in total
        </span>
      </div>
    </div>
  )
}
