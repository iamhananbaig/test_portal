import { Link } from "react-router"

import { cn } from "@/lib/utils"

/** A Test ID that opens the test (live progress while it's being taken, the result once done). */
export function TestIdLink({ id, testId, className }: { id: number; testId: string; className?: string }) {
  return (
    <Link
      to={`/admin/tests/${id}`}
      onClick={(e) => e.stopPropagation()}
      className={cn("font-mono text-xs font-semibold text-primary hover:underline", className)}
      title="Open test"
    >
      {testId}
    </Link>
  )
}
