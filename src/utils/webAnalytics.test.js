import assert from 'node:assert/strict'
import test from 'node:test'
import { injectAnalyticsScript, isValidAttributeName, isValidScriptUrl, parseWebAnalyticsConfig } from './webAnalytics.js'

function createFakeDocument() {
  const scripts = []
  return {
    scripts,
    head: {
      appendChild(node) {
        scripts.push(node)
      },
    },
    querySelector(selector) {
      if (selector === 'script[data-cm-web-analytics="true"]') {
        return scripts.find((s) => s.attributes.get('data-cm-web-analytics') === 'true') ?? null
      }
      return null
    },
    createElement(tag) {
      const attrs = new Map()
      return {
        tag,
        src: '',
        defer: false,
        async: false,
        attributes: attrs,
        setAttribute(name, value) {
          attrs.set(name, value)
        },
      }
    },
  }
}

test('validates script URLs and attribute names strictly', () => {
  assert.equal(isValidScriptUrl('https://umami.example.com/script.js'), true)
  assert.equal(isValidScriptUrl('/_analytics/script.js'), true)
  assert.equal(isValidScriptUrl('//evil.example.com/script.js'), false)
  assert.equal(isValidScriptUrl('http://insecure.example.com/script.js'), false)
  assert.equal(isValidScriptUrl('javascript:alert(1)'), false)

  assert.equal(isValidAttributeName('data-website-id'), true)
  assert.equal(isValidAttributeName('crossorigin'), true)
  assert.equal(isValidAttributeName('onload'), false)
  assert.equal(isValidAttributeName('src'), false)
})

test('injects Umami script once and respects login page toggle', () => {
  const payload = {
    schema_version: 1,
    provider: 'umami',
    track_login_page: false,
    script: {
      src: 'https://umami.example.com/script.js',
      load_mode: 'defer',
      attributes: [
        { name: 'data-website-id', value: 'site-1' },
        { name: 'data-exclude-search', value: 'true' },
        { name: 'onload', value: 'evil()' },
      ],
    },
  }

  const loginDoc = createFakeDocument()
  assert.equal(injectAnalyticsScript(payload, { isLoginPage: true, documentObject: loginDoc }), false)
  assert.equal(loginDoc.scripts.length, 0)

  const appDoc = createFakeDocument()
  assert.equal(injectAnalyticsScript(payload, { isLoginPage: false, documentObject: appDoc }), true)
  assert.equal(injectAnalyticsScript(payload, { isLoginPage: false, documentObject: appDoc }), false)
  assert.equal(appDoc.scripts.length, 1)
  assert.equal(appDoc.scripts[0].src, 'https://umami.example.com/script.js')
  assert.equal(appDoc.scripts[0].defer, true)
  assert.equal(appDoc.scripts[0].async, false)
  assert.equal(appDoc.scripts[0].attributes.get('data-website-id'), 'site-1')
  assert.equal(appDoc.scripts[0].attributes.get('data-exclude-search'), 'true')
  assert.equal(appDoc.scripts[0].attributes.has('onload'), false)
})

test('supports async custom scripts and ignores disabled config', () => {
  assert.equal(parseWebAnalyticsConfig({ schema_version: 1, provider: 'none', track_login_page: false, script: null }).provider, 'none')

  const doc = createFakeDocument()
  const ok = injectAnalyticsScript({
    schema_version: 1,
    provider: 'custom',
    track_login_page: true,
    script: {
      src: '/_analytics/custom.js',
      load_mode: 'async',
      attributes: [{ name: 'data-domain', value: 'console.example.com' }],
    },
  }, { isLoginPage: true, documentObject: doc })

  assert.equal(ok, true)
  assert.equal(doc.scripts[0].async, true)
  assert.equal(doc.scripts[0].defer, false)
  assert.equal(doc.scripts[0].attributes.get('data-domain'), 'console.example.com')
})
