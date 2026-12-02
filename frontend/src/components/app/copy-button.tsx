import * as React from "react"
import { CheckIcon, CopyIcon } from "@phosphor-icons/react"

import { Button } from "@/components/ui/button"
import { toast } from "@/lib/toast"

/** Small icon button that copies `value` (e.g. a Test ID) and confirms with a tick. Safe inside clickable rows. */
export function CopyButton({ value, label = "Copy" }: { value: string; label?: string }) {
  const [copied, setCopied] = React.useState(false)

  const copy = async (event: React.MouseEvent) => {
    event.stopPropagation()
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1500)
    } catch {
      toast.error("Could not copy", "Your browser blocked clipboard access — select the text and copy it instead.")
    }
  }

  return (
    <Button variant="ghost" size="icon-xs" aria-label={label} title={label} onClick={copy}>
      {copied ? <CheckIcon className="text-emerald-600 dark:text-emerald-400" /> : <CopyIcon />}
    </Button>
  )
}
