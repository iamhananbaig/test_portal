interface AxiosError {
  response?: { data?: { message?: string; errors?: Record<string, string[]> } }
}

export function getErrorMessage(err: unknown, fallback = 'An error occurred'): string {
  if (err && typeof err === 'object' && 'response' in err) {
    const axiosErr = err as AxiosError
    const errors = axiosErr.response?.data?.errors
    if (errors) return Object.values(errors).flat().join(', ')
    if (axiosErr.response?.data?.message) return axiosErr.response.data.message
  }
  return fallback
}

/** Readable message for a failed request or any thrown value (ifrs16-compatible name). */
export function errorMessage(error: unknown): string {
  if (error instanceof Error && !('response' in error)) return error.message
  return getErrorMessage(error, 'Something went wrong. Please try again.')
}

/** Laravel validation errors per field (422), or {}. */
export function fieldErrors(error: unknown): Record<string, string[]> {
  if (error && typeof error === 'object' && 'response' in error) {
    const data = (error as { response?: { data?: { errors?: Record<string, string[]> } } }).response?.data
    return data?.errors ?? {}
  }
  return {}
}
