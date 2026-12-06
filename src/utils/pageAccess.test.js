import test from 'node:test'
import assert from 'node:assert/strict'
import { canAccessPage, defaultPage } from './pageAccess.js'
import { accessForm, rolePermissions } from './userAccess.js'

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
    assert.ok(rolePermissions(role).some(permission => permission.id === 'read_all_assets'))
    assert.ok(!accessForm(role).permissions.includes('read_all_assets'))
  }
  assert.equal(canAccessPage({ role: 1 }, '/analysis/performance'), true)
  assert.ok(!rolePermissions(4).some(permission => permission.id === 'access_analysis'))
})
