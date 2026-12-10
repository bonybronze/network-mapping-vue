import assert from 'node:assert/strict'
import test from 'node:test'
import { reactive } from 'vue'
import { bindingPayload, generationDefaults, generationForm, generationPayload, parseAsns } from './taskGeneration.js'

test('ASN parsing normalizes prefixes and duplicates but rejects malformed or overflowing values', () => {
  assert.deepEqual(parseAsns('AS64513, as64512 64512，4294967295'), [64512, 64513, 4294967295])
  for (const value of ['0', 'AS', '12.5', '-1', '4294967296', 'AS123garbage']) assert.throws(() => parseAsns(value))
  assert.deepEqual(parseAsns(''), [])
})

test('editing preserves structured location relationships and revision without mutating saved policy', () => {
  const source = { id: 'p', revision: 3, name: 'Inventory', document: { ...generationDefaults, cidrs: ['192.0.2.0/24'], locations: [{ country: 'CN', region: '31', city_id: null }] } }
  const form = reactive(generationForm(reactive(source)))
  form.document.locations.push({ country: ' us ', region: '', city_id: 5128581 })
  form.asnsText = 'AS64512'
  const payload = generationPayload(form)
  assert.equal(payload.expected_revision, 3)
  assert.deepEqual(payload.document.locations, [{ country: 'CN', region: '31', city_id: null }, { country: 'US', region: null, city_id: 5128581 }])
  assert.equal(source.document.locations.length, 1)
  assert.deepEqual(payload.document.asns, [64512])
  form.document.locations[0].city_id = 0
  assert.throws(() => generationPayload(form))
})

test('binding retains pinned revision and clears custom fields when leaving custom mode', () => {
  const binding = { mode: 'custom', policy_id: 'p', policy_revision: 2, paused: true, accept_global: true }
  assert.equal(bindingPayload(binding, 4).policy_revision, 2)
  assert.equal(bindingPayload(binding, 4).expected_revision, 4)
  const global = bindingPayload({ ...binding, mode: 'global' }, 4)
  assert.equal(global.policy_id, null)
  assert.equal(global.policy_revision, null)
  assert.equal(global.paused, false)
  assert.equal(global.accept_global, false)
})
