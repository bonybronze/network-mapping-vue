import axios from 'axios'
import { expireCookie, getCookieValue } from './csrf.js'
import { apiBaseOrigin, isDirectFrontend, loadFrontendDeployment } from './frontendDeployment.js'

let sessionExpiredDispatched = false
let apiCsrfToken = ''

function apiPath(config = {}) {
  const url = new URL(config.url || '', config.baseURL || apiBaseOrigin())
  if (url.origin !== apiBaseOrigin()) return null
  if (!url.pathname.startsWith('/api/') && url.pathname !== '/logout') return null
  return url.pathname
}

function shouldHandleUnauthorizedResponse(response) {
  const path = apiPath(response?.config)
  if (!path) return false
  const pathname = window.location.pathname.replace(/\/+$/, '') || '/'
  const publicPage = [
    '/login',
    '/login.html',
    '/do-not-scan',
    '/do-not-scan.html',
    '/do-not-scan/query',
    '/do-not-scan/query.html',
    '/do-not-scan-query',
    '/do-not-scan-query.html',
  ].includes(pathname)
  return !publicPage || ![
    '/api/login',
    '/api/totp/verify',
    '/api/auth/human-verification',
    '/api/do-not-scan/status',
    '/api/do-not-scan/requests',
    '/api/do-not-scan/requests/query',
  ].includes(path)
}

const http = axios.create({ withCredentials: true })

export function clearSessionToken() {
  apiCsrfToken = ''
  if (getCookieValue('csrf_token')) expireCookie('csrf_token')
}

export function sessionToken() {
  return isDirectFrontend() ? apiCsrfToken : getCookieValue('csrf_token')
}

export function handleUnauthorized() {
  clearSessionToken()
  if (sessionExpiredDispatched || ['/login', '/login.html'].includes(window.location.pathname)) return
  sessionExpiredDispatched = true
  window.dispatchEvent(new CustomEvent('session-expired'))
}

export async function loadBrowserSession() {
  await loadFrontendDeployment()
  if (!isDirectFrontend()) return Boolean(sessionToken())

  const response = await http.get('/api/auth/session', {
    timeout: 10000,
    validateStatus: (status) => status === 200 || status === 401,
  })
  if (response.status === 401) return false
  if (response.data?.totp_pending) return false
  if (!apiCsrfToken) throw new Error('missing_session_csrf_token')
  return true
}

http.interceptors.request.use(async (config) => {
  await loadFrontendDeployment()
  if (!config.baseURL) config.baseURL = apiBaseOrigin()
  const path = apiPath(config)
  if (!path) {
    config.withCredentials = false
    config.headers.delete('X-CSRF-Token')
    return config
  }
  const token = sessionToken()
  if (path !== '/api/login' && token) config.headers.set('X-CSRF-Token', token)
  return config
})

http.interceptors.response.use(
  (response) => {
    const path = apiPath(response.config)
    if (isDirectFrontend() && (path === '/api/auth/session' || path === '/api/login')) {
      const token = response.headers.get('X-CSRF-Token')
      if (token && (response.status === 200 || response.data?.code === 'totp_required')) apiCsrfToken = token
    }
    if (response.status === 401 && shouldHandleUnauthorizedResponse(response)) handleUnauthorized()
    return response
  },
  (error) => {
    if (error?.response?.status === 401 && shouldHandleUnauthorizedResponse(error.response)) handleUnauthorized()
    return Promise.reject(error)
  },
)

export default http
