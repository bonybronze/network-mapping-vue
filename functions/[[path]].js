import { parseApiOrigin } from '../src/utils/frontendDeployment.js'

const proxyPrefixes = ['/api', '/mail/report-images', '/open-api/v1']
const redirectStatuses = new Set([301, 302, 303, 307, 308])

function proxyError(message, status) {
  return new Response(message, { status, headers: { 'Cache-Control': 'no-store' } })
}

function browserResponse(response, target, browserOrigin) {
  const location = response.headers.get('Location')
  if (!redirectStatuses.has(response.status) || !location) return response

  let destination
  try {
    destination = new URL(location, target)
  } catch {
    return response
  }
  if (destination.origin !== target.origin) return response

  const browserLocation = new URL(browserOrigin)
  browserLocation.pathname = destination.pathname
  browserLocation.search = destination.search
  browserLocation.hash = destination.hash
  const forwarded = new Response(response.body, response)
  forwarded.headers.set('Location', browserLocation.href)
  return forwarded
}

export async function onRequest({ request, env, next }) {
  const browserUrl = new URL(request.url)
  const { pathname } = browserUrl
  const isProxyPath = pathname === '/logout' || proxyPrefixes.some((prefix) => (
    pathname === prefix || pathname.startsWith(`${prefix}/`)
  ))
  if (!isProxyPath) return next()

  let upstreamOrigin
  try {
    upstreamOrigin = parseApiOrigin(env.PAGES_UPSTREAM_ORIGIN ?? '')
  } catch {
    return proxyError('PAGES_UPSTREAM_ORIGIN must be an HTTPS origin without a path', 503)
  }
  if (!upstreamOrigin || upstreamOrigin === browserUrl.origin) {
    return proxyError('Set PAGES_UPSTREAM_ORIGIN to the backend HTTPS origin', 503)
  }

  const target = new URL(upstreamOrigin)
  target.pathname = browserUrl.pathname
  target.search = browserUrl.search

  const upstreamRequest = new Request(target, request)
  upstreamRequest.headers.delete('Host')
  upstreamRequest.headers.delete('Forwarded')
  upstreamRequest.headers.delete('X-Forwarded-For')
  upstreamRequest.headers.set('X-Forwarded-Host', browserUrl.host)
  upstreamRequest.headers.set('X-Forwarded-Proto', browserUrl.protocol.slice(0, -1))
  const clientIp = request.headers.get('CF-Connecting-IP')
  if (clientIp) upstreamRequest.headers.set('X-Forwarded-For', clientIp)

  let response
  try {
    response = await fetch(upstreamRequest, { redirect: 'manual', cache: 'no-store' })
  } catch {
    return proxyError('The Pages Function could not reach the backend', 502)
  }
  return browserResponse(response, target, browserUrl.origin)
}
