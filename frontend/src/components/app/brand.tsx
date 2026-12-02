import { ClipboardTextIcon } from "@phosphor-icons/react"

/** App mark + name, used on the sign-in screens (same layout as the other apps' login cards). */
export function BrandMark({ subtitle }: { subtitle: string }) {
  return (
    <div className="mb-6 flex items-center gap-2">
      <div className="flex size-8 items-center justify-center rounded-md bg-primary text-primary-foreground">
        <ClipboardTextIcon className="size-4" weight="bold" />
      </div>
      <div className="leading-tight">
        <div className="text-sm font-semibold">Test Portal</div>
        <div className="text-xs text-muted-foreground">{subtitle}</div>
      </div>
    </div>
  )
}
