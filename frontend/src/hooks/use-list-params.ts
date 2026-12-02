import { useSearchParams } from 'react-router'

/**
 * List filters, page and page size kept in the URL (?status=&search=&page=&per_page=), so a filtered
 * list survives refresh, back/forward and can be shared as a link. Changing a filter resets the page.
 */
export function useListParams<K extends string>(keys: readonly K[], defaultPerPage = 25) {
  const [params, setParams] = useSearchParams()

  const filters = Object.fromEntries(keys.map((k) => [k, params.get(k) ?? ''])) as Record<K, string>
  const page = Math.max(1, Number(params.get('page')) || 1)
  const perPage = Number(params.get('per_page')) || defaultPerPage

  const setFilter = (key: K, value: string) =>
    setParams(
      (prev) => {
        if (value) prev.set(key, value)
        else prev.delete(key)
        prev.delete('page')
        return prev
      },
      { replace: true },
    )

  const setPage = (nextPage: number, nextPerPage = perPage) =>
    setParams((prev) => {
      if (nextPage > 1) prev.set('page', String(nextPage))
      else prev.delete('page')
      if (nextPerPage !== defaultPerPage) prev.set('per_page', String(nextPerPage))
      else prev.delete('per_page')
      return prev
    })

  const clear = () => setParams({}, { replace: true })
  const hasFilters = keys.some((k) => filters[k])

  return { filters, page, perPage, setFilter, setPage, clear, hasFilters }
}
