import { createContext } from 'react'

import type { Role } from '@/lib/roles'

export interface User {
  id: number
  name: string
  email: string
  role: Role
  is_active?: boolean
}

export interface AuthContextType {
  user: User | null
  token: string | null
  login: (email: string, password: string) => Promise<void>
  logout: () => Promise<void>
  isAuthenticated: boolean
}

export const AuthContext = createContext<AuthContextType | null>(null)
