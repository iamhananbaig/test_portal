import type { ReactNode } from "react"

import { useCan } from "@/hooks/use-can"
import type { Permission } from "@/lib/roles"

/** Renders children only for roles with the permission (the API enforces it regardless). */
export function Can({ perm, children }: { perm: Permission; children: ReactNode }) {
  const can = useCan()
  return can(perm) ? <>{children}</> : null
}
