import { useQuery } from '@tanstack/react-query'

import type { Category, Page } from '@/lib/types'
import api from '@/services/api'

/** All categories (the API's page cap of 100 is far above what a question bank uses), newest first. */
export function useCategories() {
  return useQuery({
    queryKey: ['categories'],
    queryFn: async () => (await api.get<Page<Category>>('/categories', { params: { per_page: 100 } })).data.data,
  })
}
