import { apiUrl, loadFrontendDeployment } from './frontendDeployment.js'

const SAFE_STATIC_ATTRIBUTES = new Set(['crossorigin', 'integrity', 'referrerpolicy', 'id'])
const DATA_ATTR_RE = /^data-[a-z0-9-]+$/
const SCRIPT_MARKER = 'data-cm-web-analytics'

export function isValidScriptUrl(raw) {
  if (typeof raw !== 'string') return false
  const value = raw.trim()
  if (!value || value.length > 2048 || /[\s\u0000-\u001f\u007f]/.test(value)) return false
  if (value.startsWith('/')) return !value.startsWith('//')
  try {
    const parsed = new URL(value)
    return parsed.protocol === 'https:' && !parsed.username && !parsed.password && !parsed.hostname.includes('*')
  } catch {
    return false
  }
}

export function isValidAttributeName(name) {
  if (typeof name !== 'string') return false
  const normalized = name.trim().toLowerCase()
  if (!normalized || normalized.length > 64) return false
  return SAFE_STATIC_ATTRIBUTES.has(normalized) || DATA_ATTR_RE.test(normalized)
}

export function parseWebAnalyticsConfig(value) {
  if (!value || value.schema_version !== 1) return null
  const provider = value.provider
  if (!['none', 'umami', 'rybbit', 'custom'].includes(provider)) return null
  const trackLoginPage = value.track_login_page === true
  if (provider === 'none' || !value.script) {
    return { schema_version: 1, provider: 'none', track_login_page: trackLoginPage, script: null }
  }
  const src = typeof value.script.src === 'string' ? value.script.src.trim() : ''
  if (!isValidScriptUrl(src)) return null
  const loadMode = value.script.load_mode === 'async' ? 'async' : 'defer'
  const rawAttributes = Array.isArray(value.script.attributes) ? value.script.attributes : []
  const attributes = []
  const seen = new Set()
  for (const attr of rawAttributes) {
    if (!attr || typeof attr.name !== 'string' || typeof attr.value !== 'string') continue
    const name = attr.name.trim().toLowerCase()
    if (!isValidAttributeName(name) || seen.has(name)) continue
    if (attr.value.length > 512 || /[\u0000-\u001f\u007f]/.test(attr.value)) continue
    seen.add(name)
    attributes.push({ name, value: attr.value })
  }
  return {
    schema_version: 1,
    provider,
    track_login_page: trackLoginPage,
    script: { src, load_mode: loadMode, attributes },
  }
}

export function injectAnalyticsScript(config, { isLoginPage = false, documentObject = globalThis.document } = {}) {
  if (!documentObject?.head) return false
  const parsed = parseWebAnalyticsConfig(config)
  if (!parsed || parsed.provider === 'none' || !parsed.script) return false
  if (isLoginPage && !parsed.track_login_page) return false
  if (documentObject.querySelector(`script[${SCRIPT_MARKER}="true"]`)) return false

  const script = documentObject.createElement('script')
  script.setAttribute(SCRIPT_MARKER, 'true')
  script.src = parsed.script.src
  if (parsed.script.load_mode === 'async') {
    script.async = true
  } else {
    script.defer = true
  }
  for (const attr of parsed.script.attributes) {
    script.setAttribute(attr.name, attr.value)
  }
  documentObject.head.appendChild(script)
  return true
}

let initPromise = null

export function initWebAnalytics({ isLoginPage = false } = {}) {
  if (initPromise) return initPromise
  initPromise = loadFrontendDeployment()
    .catch(() => {})
    .then(() => fetch(apiUrl('/api/web-analytics/public'), {
      cache: 'no-store',
      credentials: 'same-origin',
      signal: AbortSignal.timeout(10000),
    }))
    .then((response) => (response.ok ? response.json() : null))
    .then((data) => injectAnalyticsScript(data, { isLoginPage }))
    .catch(() => false)
  return initPromise
}
