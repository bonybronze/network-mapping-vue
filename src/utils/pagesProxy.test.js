import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { onRequest } from '../../functions/[[path]].js'

const pagesOrigin = 'https://console.pages.dev'
const upstreamOrigin = 'https://api.example.com'

function context(path, init, origin = upstreamOrigin) {
  return {
    request: new Request(`${pagesOrigin}${path}`, init),
    env: { PAGES_UPSTREAM_ORIGIN: origin },
    next: () => new Response('static asset'),
  }
}

test('static requests pass through and missing or invalid upstreams return 503', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', () => assert.fail('unexpected upstream request'))
  for (const path of ['/login', '/assets/app.js', '/runtime-config.json', '/apiary', '/logout/other', '/mail/report-images-old', '/open-api/v10']) {
    assert.equal(await (await onRequest(context(path))).text(), 'static asset')
  }
  for (const origin of ['', 'http://api.example.com', 'https://api.example.com/api', pagesOrigin]) {
    assert.equal((await onRequest(context('/api/auth/session', undefined, origin))).status, 503)
  }
  assert.equal(fetch.mock.callCount(), 0)
})

test('every configured Pages route reaches the upstream', async (t) => {
  const routes = JSON.parse(readFileSync(new URL('../../public/_routes.json', import.meta.url), 'utf8'))
  t.mock.method(globalThis, 'fetch', (request) => new Response(request.url))
  for (const route of routes.include) {
    const path = route.replace(/\*$/, 'example/subpath')
    assert.equal(await (await onRequest(context(path))).text(), `${upstreamOrigin}${path}`)
  }
})

test('requests retain their path, query, body and cookies, and responses retain status and cookies', async (t) => {
  const response = new Response('invalid input', { status: 422 })
  response.headers.append('Set-Cookie', 'session=abc; Path=/; HttpOnly; Secure')
  response.headers.append('Set-Cookie', 'csrf_token=def; Path=/; Secure')
  t.mock.method(globalThis, 'fetch', async (request, options) => {
    assert.equal(request.url, `${upstreamOrigin}/api/upload?kind=a%2Bb`)
    assert.equal(request.method, 'POST')
    assert.equal(request.headers.get('Cookie'), 'session=old')
    assert.equal(request.headers.get('X-CSRF-Token'), 'old-token')
    assert.equal(request.headers.get('Origin'), pagesOrigin)
    assert.equal(request.headers.get('X-Forwarded-Host'), 'console.pages.dev')
    assert.equal(request.headers.get('X-Forwarded-Proto'), 'https')
    assert.equal(request.headers.get('X-Forwarded-For'), '192.0.2.1')
    assert.deepEqual(options, { redirect: 'manual', cache: 'no-store' })
    assert.equal((await request.formData()).get('name'), 'example')
    return response
  })

  const form = new FormData()
  form.append('name', 'example')
  const result = await onRequest(context('/api/upload?kind=a%2Bb', {
    method: 'POST',
    body: form,
    headers: {
      Cookie: 'session=old',
      Origin: pagesOrigin,
      'CF-Connecting-IP': '192.0.2.1',
      'X-CSRF-Token': 'old-token',
    },
  }))
  assert.equal(result.status, 422)
  assert.deepEqual(result.headers.getSetCookie(), response.headers.getSetCookie())
  assert.equal(await result.text(), 'invalid input')
})

test('backend redirects stay on the Pages origin and external redirects keep their destination', async (t) => {
  t.mock.method(globalThis, 'fetch', (request) => request.url.endsWith('/logout') ? new Response(null, {
    status: 303,
    headers: { Location: `${upstreamOrigin}/login?from=logout#form`, 'Set-Cookie': 'session=; Max-Age=0; Path=/' },
  }) : Response.redirect('https://login.example.net/authorize'))

  const logout = await onRequest(context('/logout'))
  assert.equal(logout.status, 303)
  assert.equal(logout.headers.get('Location'), `${pagesOrigin}/login?from=logout#form`)
  assert.deepEqual(logout.headers.getSetCookie(), ['session=; Max-Age=0; Path=/'])
  const sso = await onRequest(context('/api/auth/sso/start'))
  assert.equal(sso.headers.get('Location'), 'https://login.example.net/authorize')
})

test('event streams return their first chunk before the upstream closes', { timeout: 1000 }, async (t) => {
  const events = new TransformStream()
  const writer = events.writable.getWriter()
  t.mock.method(globalThis, 'fetch', () => new Response(events.readable, {
    headers: { 'Content-Type': 'text/event-stream' },
  }))
  const result = await onRequest(context('/api/reports/events'))
  const reader = result.body.getReader()
  const event = new TextEncoder().encode('data: updated\n\n')
  const written = writer.write(event)
  assert.deepEqual(await reader.read(), { value: event, done: false })
  await written
  await writer.close()
  assert.equal((await reader.read()).done, true)
})

test('a failed upstream fetch returns 502', async (t) => {
  t.mock.method(globalThis, 'fetch', () => Promise.reject(new TypeError('fetch failed')))
  const result = await onRequest(context('/mail/report-images/report.png'))
  assert.equal(result.status, 502)
  assert.equal(result.headers.get('Cache-Control'), 'no-store')
})
