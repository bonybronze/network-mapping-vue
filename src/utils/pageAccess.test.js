import test from 'node:test'
import assert from 'node:assert/strict'
import { canAccessPage, defaultPage } from './pageAccess.js'
import { accessForm, rolePermissions } from './userAccess.js'

test('account-owned groups are available independently of business grants', () => {
  for (const role of [1, 2, 3, 4]) assert.equal(canAccessPage({ role }, '/user/groups'), true)
  assert.equal(canAccessPage(null, '/user/groups'), false)
})

test('signed-in users can open their inbox independently of notification channel management', () => {
  for (const role of [1, 2, 3, 4]) {
    assert.equal(canAccessPage({ role }, '/notifications'), true)
    assert.equal(canAccessPage({ role }, '/setting/notifications'), role === 1)
  }
  assert.equal(canAccessPage(null, '/notifications'), false)
})

test('analysis access is independent from result access', () => {
  for (const role of [2, 3]) {
    const analyst = { role, access_analysis: true }
    const reader = { role, read_results: true }
    assert.equal(defaultPage(analyst), '/analysis/scan')
    for (const path of ['/analysis', '/analysis/scan', '/analysis/statistics']) {
      assert.equal(canAccessPage(analyst, path), true)
      assert.equal(canAccessPage(reader, path), false)
    }
    for (const path of ['/task', '/search.html', '/analysis/performance']) {
      assert.equal(canAccessPage(analyst, path), false)
    }
    assert.ok(rolePermissions(role).some(permission => permission.id === 'access_analysis'))
    assert.ok(!accessForm(role).permissions.includes('access_analysis'))
    assert.ok(!rolePermissions(role).some(permission => permission.id === 'search_all_data' || permission.id === 'read_all_assets'))
    assert.ok(!accessForm(role, { permissions: ['read_results', 'search_all_data', 'read_all_assets'] }).permissions.includes('read_all_assets'))
    assert.ok(rolePermissions(role).some(permission => permission.id === 'read_web_detection'))
    assert.ok(accessForm(role).permissions.includes('read_web_detection'))
    assert.ok(rolePermissions(role).some(permission => permission.id === 'read_service_identification'))
    assert.ok(accessForm(role).permissions.includes('read_service_identification'))
  }
  assert.equal(canAccessPage({ role: 1 }, '/analysis/performance'), true)
  assert.ok(!rolePermissions(4).some(permission => permission.id === 'access_analysis'))
  assert.ok(!rolePermissions(4).some(permission => permission.id === 'read_web_detection'))
  assert.ok(!rolePermissions(4).some(permission => permission.id === 'read_service_identification'))
})

test('domain discovery and domain assets are restricted to administrators', () => {
  const admin = { role: 1 }
  assert.equal(canAccessPage(admin, '/domain-discovery'), true)
  assert.equal(canAccessPage(admin, '/domain-discovery/scopes/0190f0a0-0000-7000-8000-000000000000'), true)
  assert.equal(canAccessPage(admin, '/domains/example.com'), true)

  const reader = { role: 3, read_results: true }
  assert.equal(canAccessPage(reader, '/domain-discovery'), false)
  assert.equal(canAccessPage(reader, '/domain-discovery/scopes/0190f0a0-0000-7000-8000-000000000000'), false)
  assert.equal(canAccessPage(reader, '/domains/example.com'), false)
  assert.equal(canAccessPage({ role: 3, access_analysis: true }, '/domain-discovery'), false)
  assert.equal(canAccessPage({ role: 2, legacy_user: true }, '/domain-discovery/scopes/x'), false)
  assert.equal(canAccessPage({ role: 2, legacy_user: true }, '/domains/example.com'), false)
})
