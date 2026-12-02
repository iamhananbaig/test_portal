import { ShieldWarningIcon } from "@phosphor-icons/react"

/** Small warning shown in lists when the candidate left the test tab/window during the test. */
export function LeftTestBadge({ count }: { count: number | null | undefined }) {
  if (!count) return null
  return (
    <span
      className="inline-flex items-center gap-0.5 text-[0.7rem] font-medium text-amber-700 dark:text-amber-400"
      title={`Left the test ${count} time${count === 1 ? "" : "s"} (tab or window switch)`}
    >
      <ShieldWarningIcon className="size-3.5" weight="fill" />
      {count}
    </span>
  )
}
