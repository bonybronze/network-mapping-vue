import assert from 'node:assert/strict'
import test from 'node:test'
import {
  RESULT_VIEWS,
  normalizeResultView,
  otherResultView,
  preferredResultView,
} from './searchResultViews.js'

test('RESULT_VIEWS lists ip and domain_endpoint', () => {
  assert.deepEqual(RESULT_VIEWS, ['ip', 'domain_endpoint'])
})

test('normalizeResultView accepts valid views and rejects others', () => {
  assert.equal(normalizeResultView('ip'), 'ip')
  assert.equal(normalizeResultView('domain_endpoint'), 'domain_endpoint')
  assert.equal(normalizeResultView('mapping'), null)
  assert.equal(normalizeResultView(''), null)
  assert.equal(normalizeResultView(null), null)
  assert.equal(normalizeResultView(undefined), null)
})

test('otherResultView toggles between ip and domain_endpoint', () => {
  assert.equal(otherResultView('ip'), 'domain_endpoint')
  assert.equal(otherResultView('domain_endpoint'), 'ip')
})

test('preferredResultView keeps current view when it has results', () => {
  const states = {
    ip: { result: { total: 5 }, error: null },
    domain_endpoint: { result: { total: 12 }, error: null },
  }
  assert.equal(preferredResultView('ip', states, false), 'ip')
  assert.equal(preferredResultView('domain_endpoint', states, false), 'domain_endpoint')
})

test('preferredResultView switches when current total is 0 and other has results', () => {
  const states = {
    ip: { result: { total: 0 }, error: null },
    domain_endpoint: { result: { total: 3 }, error: null },
  }
  assert.equal(preferredResultView('ip', states, false), 'domain_endpoint')
})

test('preferredResultView switches when current has error and other has results', () => {
  const states = {
    ip: { result: null, error: { message: 'unsupported' } },
    domain_endpoint: { result: { total: 4 }, error: null },
  }
  assert.equal(preferredResultView('ip', states, false), 'domain_endpoint')
})

test('preferredResultView stays on current view when both are empty', () => {
  const states = {
    ip: { result: { total: 0 }, error: null },
    domain_endpoint: { result: { total: 0 }, error: null },
  }
  assert.equal(preferredResultView('ip', states, false), 'ip')
  assert.equal(preferredResultView('domain_endpoint', states, false), 'domain_endpoint')
})

test('preferredResultView stays on current view when user already touched tabs', () => {
  const states = {
    ip: { result: { total: 0 }, error: null },
    domain_endpoint: { result: { total: 8 }, error: null },
  }
  assert.equal(preferredResultView('ip', states, true), 'ip')
})

test('preferredResultView works with count-only totals when inactive result is not loaded yet', () => {
  const states = {
    ip: { result: { total: 0 }, total: 0, error: null },
    domain_endpoint: { result: null, total: 6, error: null },
  }
  assert.equal(preferredResultView('ip', states, false), 'domain_endpoint')
})
