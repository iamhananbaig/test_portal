import * as React from "react"
import { keepPreviousData, useQuery } from "@tanstack/react-query"

import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "@/components/ui/combobox"
import { useDebounce } from "@/hooks/useDebounce"
import type { CandidateOption, Page } from "@/lib/types"
import api from "@/services/api"

const label = (c: CandidateOption) => [c.name, c.employee_id, c.phone ?? c.email ?? c.cnic].filter(Boolean).join(' — ')

/**
 * Candidate combobox that searches the server as you type (name, CNIC or email), so it works for any
 * number of candidates — not just the first page.
 */
export function CandidatePicker({
  id,
  value,
  onChange,
  placeholder = "Search name, employee ID, phone, email or CNIC…",
}: {
  id?: string
  value: CandidateOption | null
  onChange: (candidate: CandidateOption | null) => void
  placeholder?: string
}) {
  const [input, setInput] = React.useState("")
  // Once a candidate is picked the input shows their label; don't search for that text.
  const term = value && input === label(value) ? "" : input.trim()
  const search = useDebounce(term, 250)

  const query = useQuery({
    queryKey: ["candidates", "picker", search],
    queryFn: async () =>
      (await api.get<Page<CandidateOption>>("/candidates", { params: { search: search || undefined, per_page: 20 } })).data.data,
    placeholderData: keepPreviousData,
  })

  // Keep the selected candidate in the list so the combobox can show it even when it isn't a match.
  const items = React.useMemo(() => {
    const found = query.data ?? []
    return value && !found.some((c) => c.id === value.id) ? [value, ...found] : found
  }, [query.data, value])

  return (
    <Combobox
      autoHighlight
      filter={null}
      items={items}
      value={value}
      inputValue={input}
      onInputValueChange={setInput}
      itemToStringLabel={label}
      isItemEqualToValue={(a: CandidateOption, b: CandidateOption) => a.id === b.id}
      onValueChange={(next: CandidateOption | null) => onChange(next)}
    >
      <ComboboxInput id={id} placeholder={placeholder} className="w-full" showClear={Boolean(value)} />
      <ComboboxContent>
        <ComboboxEmpty>{query.isFetching ? "Searching…" : "No candidate matches."}</ComboboxEmpty>
        <ComboboxList>
          {(c: CandidateOption) => (
            // Two lines so people with the same name can be told apart; pr-7 keeps text clear of the tick.
            <ComboboxItem key={c.id} value={c} className="items-start pr-7">
              <span className="min-w-0 flex-1">
                <span className="flex items-baseline gap-2">
                  <span className="truncate font-medium">{c.name}</span>
                  {c.employee_id && <span className="shrink-0 font-mono text-[0.65rem] text-muted-foreground">{c.employee_id}</span>}
                  {c.designation && <span className="truncate text-[0.65rem] text-muted-foreground">{c.designation}</span>}
                </span>
                <span className="block truncate text-[0.65rem] text-muted-foreground">
                  {[c.phone, c.email, c.cnic].filter(Boolean).join(' · ') || 'No contact details'}
                </span>
              </span>
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  )
}
