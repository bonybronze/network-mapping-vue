import assert from 'node:assert/strict'
import test from 'node:test'
import { parseApiOrigin } from './frontendDeployment.js'

test('defines the direct API origin without URL components or wildcard hosts', () => {
  assert.equal(parseApiOrigin(''), '')
  assert.equal(parseApiOrigin('https://api.example.com:8443'), 'https://api.example.com:8443')
  for (const value of [undefined, '//api.example.com', 'http://api.example.com', 'https://*.example.com',
    'https://user@api.example.com', 'https://api.example.com/', 'https://api.example.com/path',
    'https://api.example.com?q=1']) {
    assert.throws(() => parseApiOrigin(value))
  }
})

test('direct sessions take the CSRF token from the configured backend only', async (t) => {
  const ui = 'https://ui.example.com'
  const api = 'https://api.example.com'
  const events = []
  globalThis.window = {
    location: new URL('/login', ui),
    dispatchEvent: event => events.push(event.type),
  }
  globalThis.document = { cookie: 'csrf_token=unrelated-ui-cookie' }
  t.after(() => {
    delete globalThis.window
    delete globalThis.document
  })
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    assert.equal(options.credentials, 'same-origin')
    assert.equal(options.redirect, 'error')
    return new Response(JSON.stringify({ api_origin: api }))
  })
  const { default: http, loadBrowserSession, sessionToken } = await import('./http.js')
  const requests = []
  http.defaults.adapter = async (config) => {
    requests.push(config)
    if (config.url === '/api/login') {
      return { config, status: 401, headers: { 'X-CSRF-Token': 'pending-token' }, data: { code: 'totp_required' } }
    }
    if (config.url === '/api/auth/session') {
      return { config, status: 200, headers: { 'X-CSRF-Token': 'authenticated-token' }, data: {} }
    }
    return { config, status: 200, headers: {}, data: {} }
  }

  await http.post('/api/login', {})
  assert.equal(requests[0].headers.has('X-CSRF-Token'), false)
  assert.equal(sessionToken(), 'pending-token')
  await http.post('/api/totp/verify', {})
  assert.equal(requests[1].baseURL, api)
  assert.equal(requests[1].withCredentials, true)
  assert.equal(requests[1].headers.get('X-CSRF-Token'), 'pending-token')

  assert.equal(await loadBrowserSession(), true)
  await http.get('/logout')
  assert.equal(requests.at(-1).headers.get('X-CSRF-Token'), 'authenticated-token')

  await http.get('https://other.example.com/api/auth/session')
  assert.equal(requests.at(-1).withCredentials, false)
  assert.equal(requests.at(-1).headers.has('X-CSRF-Token'), false)
  assert.deepEqual(events, [])
})
