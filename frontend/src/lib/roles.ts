export type Role = 'admin' | 'hr' | 'marker' | 'viewer'

/** What a role may do. Mirrors the API's route groups (the API enforces it; the UI just hides). */
export type Permission = 'manage' | 'mark' | 'admin'

const PERMISSIONS: Record<Role, Permission[]> = {
  admin: ['manage', 'mark', 'admin'],
  hr: ['manage'],
  marker: ['mark'],
  viewer: [],
}

export const ROLES: { value: Role; label: string; description: string }[] = [
  { value: 'admin', label: 'Admin', description: 'Everything, including users and the audit log' },
  { value: 'hr', label: 'HR', description: 'People, tests, question bank and reports' },
  { value: 'marker', label: 'Marker', description: 'Marks descriptive answers; can view tests and results' },
  { value: 'viewer', label: 'Viewer', description: 'Read-only: tests, results and reports' },
]

export function roleCan(role: Role | undefined, permission: Permission): boolean {
  return Boolean(role && PERMISSIONS[role]?.includes(permission))
}
