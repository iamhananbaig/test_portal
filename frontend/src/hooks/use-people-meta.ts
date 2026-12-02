import { useQuery } from '@tanstack/react-query'

import api from '@/services/api'

/** Departments and designations already in use (form suggestions and filters). */
export function usePeopleMeta() {
  return useQuery({
    queryKey: ['candidates', 'meta'],
    queryFn: async () => (await api.get<{ departments: string[]; designations: string[] }>('/candidates/meta')).data,
    staleTime: 60_000,
  })
}
