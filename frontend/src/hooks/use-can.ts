import { useCallback } from 'react'

import { useAuth } from '@/context/useAuth'
import { roleCan, type Permission } from '@/lib/roles'

/** `can('manage')` — whether the signed-in user's role allows an action (hide what they can't do). */
export function useCan() {
  const { user } = useAuth()
  return useCallback((permission: Permission) => roleCan(user?.role, permission), [user?.role])
}
