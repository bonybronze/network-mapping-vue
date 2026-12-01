let apiOrigin = ''
let manifestRequest

export function parseApiOrigin(value) {
  if (value === '') return ''
  if (typeof value !== 'string') throw new Error('invalid_api_origin')
  const url = new URL(value)
  if (url.protocol !== 'https:' || url.hostname.includes('*') || value !== url.origin) throw new Error('invalid_api_origin')
  return value
}

export function loadFrontendDeployment() {
  if (!manifestRequest) {
    manifestRequest = fetch('/runtime-config.json', {
      cache: 'no-store',
      credentials: 'same-origin',
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
    }).then(async (response) => {
      // Support older bundled servers and static installations without a manifest.
      if (response.status === 404) return
      if (!response.ok) throw new Error('frontend_config_unavailable')
      apiOrigin = parseApiOrigin((await response.json()).api_origin)
    }).catch((error) => {
      manifestRequest = undefined
      throw error
    })
  }
  return manifestRequest
}

export function apiBaseOrigin() {
  return apiOrigin || window.location.origin
}

export function isDirectFrontend() {
  return apiBaseOrigin() !== window.location.origin
}

export function apiUrl(path) {
  const origin = apiOrigin || globalThis.window?.location.origin
  return origin ? new URL(path, origin).href : path
}
