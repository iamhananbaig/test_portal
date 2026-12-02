import * as React from "react"

import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select"
import { usePeopleMeta } from "@/hooks/use-people-meta"

/**
 * Department / designation picker from the managed lists (Settings → Departments & designations).
 * A value that was later switched off stays selectable for the person who already has it.
 */
export function LookupSelect({
  type,
  value,
  onChange,
  id,
  ...rest
}: { type: "department" | "designation"; value: string; onChange: (value: string) => void; id?: string } & Omit<
  React.ComponentProps<typeof NativeSelect>,
  "value" | "onChange" | "type"
>) {
  const meta = usePeopleMeta()
  const names = (type === "department" ? meta.data?.departments : meta.data?.designations) ?? []
  const options = value && !names.includes(value) ? [value, ...names] : names

  return (
    <NativeSelect id={id} className="w-full" value={value} onChange={(e) => onChange(e.target.value)} {...rest}>
      <NativeSelectOption value="">{type === "department" ? "No department" : "No designation"}</NativeSelectOption>
      {options.map((n) => (
        <NativeSelectOption key={n} value={n}>
          {n}
        </NativeSelectOption>
      ))}
    </NativeSelect>
  )
}
