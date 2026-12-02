import axios, { type AxiosError, type InternalAxiosRequestConfig } from 'axios'

const api = axios.create({
  baseURL: '/api',
  headers: {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  },
})

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('token')
  if (token) {
    config.headers.Authorization = `Bearer ${token}`
  }
  return config
})

// Endpoints whose 401 means "bad credentials / dead session", not "token expired, try refreshing".
const NO_REFRESH_URLS = ['/auth/login', '/auth/refresh']

// Single in-flight refresh shared by every request that 401s at the same time,
// since the backend blacklists the old token on first use.
let refreshPromise: Promise<string> | null = null

function refreshToken(): Promise<string> {
  if (!refreshPromise) {
    const current = localStorage.getItem('token')
    refreshPromise = axios
      .post<{ token: string }>('/api/auth/refresh', null, {
        headers: { Accept: 'application/json', Authorization: `Bearer ${current}` },
      })
      .then((res) => {
        localStorage.setItem('token', res.data.token)
        return res.data.token
      })
      .finally(() => {
        refreshPromise = null
      })
  }
  return refreshPromise
}

function forceLogout() {
  localStorage.removeItem('token')
  localStorage.removeItem('user')
  if (window.location.pathname !== '/admin/login') {
    window.location.href = '/admin/login'
  }
}

api.interceptors.response.use(
  (response) => response,
  async (error: AxiosError) => {
    const config = error.config as (InternalAxiosRequestConfig & { _retried?: boolean }) | undefined
    const url = config?.url ?? ''

    // A failed login must surface its error message, not reload the page.
    if (error.response?.status !== 401 || !config || NO_REFRESH_URLS.some((u) => url.endsWith(u))) {
      return Promise.reject(error)
    }

    if (config._retried || !localStorage.getItem('token')) {
      forceLogout()
      return Promise.reject(error)
    }

    try {
      const token = await refreshToken()
      config._retried = true
      config.headers.Authorization = `Bearer ${token}`
      return api(config)
    } catch {
      forceLogout()
      return Promise.reject(error)
    }
  },
)

export const candidateApi = axios.create({
  baseURL: '/api',
  headers: {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  },
})

export default api
