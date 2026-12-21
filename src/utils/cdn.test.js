import assert from 'node:assert/strict'
import test from 'node:test'
import {
  cdnDedicatedAsnsInList,
  cdnFrontingLabel,
  cdnKindLabel,
  cdnStatusBadgeClass,
  cdnStatusLabel,
  cdnSummaryText,
  isCdnDedicatedAsn,
  isCdnHit,
} from './cdn.js'

test('isCdnHit and status helpers behave consistently', () => {
  assert.equal(isCdnHit(null), false)
  assert.equal(isCdnHit({ is_cdn: false, status: 'none' }), false)
  assert.equal(isCdnHit({ is_cdn: false, status: 'expired', provider: 'cloudflare' }), false)
  assert.equal(isCdnHit({ is_cdn: true, status: 'confirmed', provider: 'cloudflare' }), true)
  assert.equal(isCdnHit({ is_cdn: true, status: 'suspected', provider: 'wangsu' }), false)
  assert.equal(cdnStatusBadgeClass('confirmed'), 'badge-warning')
  assert.equal(cdnStatusBadgeClass('likely'), 'badge-info')
  assert.equal(cdnStatusBadgeClass('expired'), 'badge-ghost')
  assert.ok(cdnStatusLabel('expired'))
  assert.equal(cdnKindLabel('cdn'), 'CDN')
  assert.equal(cdnFrontingLabel('none'), '')
  assert.ok(cdnSummaryText({ provider: 'cloudflare', status: 'confirmed', layered: true }).includes('cloudflare'))
})

test('CDN dedicated ASN helpers normalize AS prefix', () => {
  assert.equal(isCdnDedicatedAsn('13335'), true)
  assert.equal(isCdnDedicatedAsn('AS13335'), true)
  assert.equal(isCdnDedicatedAsn('as54113'), true)
  assert.equal(isCdnDedicatedAsn('16509'), false)
  assert.deepEqual(cdnDedicatedAsnsInList(['AS13335', '16509', '54113']), ['13335', '54113'])
})
