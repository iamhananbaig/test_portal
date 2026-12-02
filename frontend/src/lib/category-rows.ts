import type { Category } from "@/lib/types"

export type CategoryRow = { category_id: string; count: string }

/** Problems that block saving: missing category/count, or more questions than the category has. */
export function categoryRowProblems(rows: CategoryRow[], categories: Category[]): string[] {
  const problems: string[] = []
  if (!rows.length) problems.push("Add at least one category.")
  rows.forEach((row, i) => {
    const n = Number(row.count)
    if (!row.category_id) problems.push(`Row ${i + 1}: choose a category.`)
    else if (!row.count || !Number.isInteger(n) || n < 1) problems.push(`Row ${i + 1}: enter a whole number of questions.`)
    else {
      const cat = categories.find((c) => String(c.id) === row.category_id)
      const available = cat?.active_questions_count
      if (cat && available !== undefined && n > available) {
        problems.push(`${cat.name}: ${n} requested but only ${available} active question${available === 1 ? "" : "s"}.`)
      }
    }
  })
  return problems
}
