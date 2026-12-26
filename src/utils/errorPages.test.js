import assert from 'node:assert/strict'
import test from 'node:test'
import { i18n } from '../i18n/index.js'
import { normalizeErrorStatus, resolveErrorPage, resolveStartupErrorStatus } from './errorPages.js'

test('resolves localized titles, descriptions and primary actions for standard error codes', () => {
  const previous = i18n.global.locale.value
  try {
    i18n.global.locale.value = 'zh-CN'
    const notFoundZh = resolveErrorPage(404)
    assert.equal(notFoundZh.statusCode, 404)
    assert.equal(notFoundZh.title, '页面未找到')
    assert.equal(notFoundZh.retryPrimary, false)
    assert.equal(notFoundZh.documentTitle, '404 · 页面未找到 · Cyberspace Mapping')

    const forbiddenZh = resolveErrorPage(403)
    assert.equal(forbiddenZh.title, '禁止访问')
    assert.equal(forbiddenZh.retryPrimary, false)

    const internalZh = resolveErrorPage(500)
    assert.equal(internalZh.title, '服务器内部错误')
    assert.equal(internalZh.retryPrimary, true)

    const unavailableZh = resolveErrorPage(503)
    assert.equal(unavailableZh.title, '服务暂不可用')
    assert.equal(unavailableZh.retryPrimary, true)

    i18n.global.locale.value = 'en'
    assert.equal(resolveErrorPage(404).title, 'Page Not Found')
    assert.equal(resolveErrorPage(403).title, 'Forbidden')
    assert.equal(resolveErrorPage(500).title, 'Internal Server Error')
    assert.equal(resolveErrorPage(503).title, 'Service Unavailable')
  } finally {
    i18n.global.locale.value = previous
  }
})

test('normalizes invalid status codes and preserves custom overrides', () => {
  assert.equal(normalizeErrorStatus('403'), 403)
  assert.equal(normalizeErrorStatus('not-a-code', 404), 404)
  assert.equal(normalizeErrorStatus(200, 500), 500)
  assert.equal(resolveStartupErrorStatus(undefined), 503)
  assert.equal(resolveStartupErrorStatus(500), 500)

  const custom = resolveErrorPage(403, {
    description: 'Custom permission message',
  })
  assert.equal(custom.statusCode, 403)
  assert.equal(custom.description, 'Custom permission message')

  const unknown = resolveErrorPage(418)
  assert.equal(unknown.statusCode, 418)
  assert.equal(unknown.retryPrimary, false)
})
