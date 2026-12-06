import assert from 'node:assert/strict'
import test from 'node:test'
import {
  DEFAULT_AUTO_ROOTS_PER_DAY, MAX_AUTO_ROOTS_PER_DAY, buildAssetQuery, defaultScopeForm, formToPayload,
  parseLines, scopeError, scopeToForm, validateScopeForm,
} from './domainScope.js'

test('new scopes default to fully automatic related-root inclusion with a large quota', () => {
  const form = defaultScopeForm()
  assert.equal(form.root_inclusion, 'auto')
  assert.equal(form.max_auto_roots_per_day, DEFAULT_AUTO_ROOTS_PER_DAY)
  assert.ok(DEFAULT_AUTO_ROOTS_PER_DAY >= 1000)
})

test('form and server documents round-trip without losing settings', () => {
  const scope = {
    name: '主站', enabled: false, revision: 4,
    config: {
      mode: 'scan', domains: ['example.com', 'example.org'], networks: ['203.0.113.0/24'], network_domains: true,
      excluded_domains: ['old.example.com'], authorized_cidrs: ['203.0.113.0/24'], excluded_cidrs: [],
      resolver_id: 'site', ports: '80,443',
      modules: { ct_crtsh: { enabled: false, interval_seconds: 3600 }, local_inventory: { enabled: true, interval_seconds: 7200 } },
      root_inclusion: 'auto_passive', max_auto_roots_per_day: 5000, included_roots: ['corp.example.net'],
      budget: { max_depth: 3, dns_refresh_seconds: 3600, port_refresh_seconds: 86400, retry_seconds: 60, dns_batch_size: 100, port_batch_size: 50 },
    },
  }
  const payload = formToPayload(scopeToForm(scope))
  assert.equal(payload.revision, 4)
  assert.equal(payload.enabled, false)
  for (const key of Object.keys(scope.config)) assert.deepEqual(payload.config[key], scope.config[key], key)
})

test('line parsing accepts newlines, commas and spaces and removes duplicates', () => {
  assert.deepEqual(parseLines('a.com, b.com\n a.com;c.com  '), ['a.com', 'b.com', 'c.com'])
  assert.deepEqual(formToPayload({ ...defaultScopeForm(), name: 'x', domains: 'Example.COM.' }).config.domains, ['example.com'])
})

test('validation mirrors server bounds including the configurable inclusion quota', () => {
  const form = { ...defaultScopeForm(), name: 'x', domains: 'example.com' }
  assert.deepEqual(validateScopeForm(form), [])
  assert.ok(validateScopeForm({ ...form, domains: '' }).length)
  assert.ok(validateScopeForm({ ...form, mode: 'scan' }).length)
  assert.deepEqual(validateScopeForm({ ...form, mode: 'scan', authorized_cidrs: '203.0.113.0/24' }), [])
  assert.deepEqual(validateScopeForm({ ...form, max_auto_roots_per_day: MAX_AUTO_ROOTS_PER_DAY }), [])
  assert.ok(validateScopeForm({ ...form, max_auto_roots_per_day: 0 }).length)
  assert.ok(validateScopeForm({ ...form, max_auto_roots_per_day: MAX_AUTO_ROOTS_PER_DAY + 1 }).length)
  assert.ok(validateScopeForm({ ...form, networks: 'not-a-cidr' }).length)
})

test('quick filters compose with the free query', () => {
  assert.equal(buildAssetQuery({}), '')
  assert.equal(
    buildAssetQuery({ query: 'admin OR api', status: 'resolved', source: 'ct_crtsh', minConfidence: 60, authorizedOnly: true }),
    '(admin OR api) AND status = "resolved" AND source = "ct_crtsh" AND confidence >= 60 AND authorized = true',
  )
})

test('server errors map to readable messages and keep validation text', () => {
  assert.equal(scopeError({ response: { data: { code: 'invalid_scope', message: '端口扫描模式需要配置授权网段' } } }), '端口扫描模式需要配置授权网段')
  assert.notEqual(scopeError({ response: { data: { code: 'scope_revision_conflict' } } }), 'scope_revision_conflict')
  assert.ok(scopeError(new Error('network')))
})
