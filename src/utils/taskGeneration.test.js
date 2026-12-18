import assert from 'node:assert/strict'
import test from 'node:test'
import { reactive } from 'vue'
import { tr } from '../i18n/index.js'
import { bindingPayload, generationDefaults, generationForm, generationPayload, parseAsns } from './taskGeneration.js'

test('ASN parsing normalizes prefixes and duplicates but rejects malformed or overflowing values', () => {
  assert.deepEqual(parseAsns('AS64513, as64512 64512，4294967295'), [64512, 64513, 4294967295])
  for (const value of ['0', 'AS', '12.5', '-1', '4294967296', 'AS123garbage']) assert.throws(() => parseAsns(value))
  assert.deepEqual(parseAsns(''), [])
})

test('CIDRs and included ASNs may be omitted individually, but not together', () => {
  const form = generationForm()
  form.name = 'Inventory'
  assert.throws(() => generationPayload(form), { message: tr('目标网段和包含 ASN 至少填写一项。') })
  form.asnsText = 'AS64512'
  assert.deepEqual(generationPayload(form).document.cidrs, [])
  form.asnsText = ''; form.cidrsText = '192.0.2.0/24'
  assert.deepEqual(generationPayload(form).document.asns, [])
  form.asnsText = 'AS64512'
  assert.deepEqual(generationPayload(form).document.asns, [64512])
  form.cidrsText = ''; form.asnsText = ''; form.excludedAsnsText = 'AS64513'
  assert.throws(() => generationPayload(form), { message: tr('目标网段和包含 ASN 至少填写一项。') })
})

test('unlimited default budgets serialize as zero and explicit budgets are preserved', () => {
  const form = generationForm()
  form.name = 'Inventory'; form.asnsText = 'AS64512'
  const unlimited = generationPayload(form).document
  assert.equal(unlimited.daily_task_limit, 0)
  assert.equal(unlimited.daily_address_limit, 0)
  form.document.daily_task_limit = 20; form.document.daily_address_limit = 512
  const limited = generationPayload(form).document
  assert.equal(limited.daily_task_limit, 20)
  assert.equal(limited.daily_address_limit, 512)
})

test('port tags and bulk input serialize as a required port expression', () => {
  const form = generationForm()
  form.name = 'Inventory'; form.asnsText = 'AS64512'
  form.document.ports = '80, 443\n8000 - 8100'
  assert.equal(generationPayload(form).document.ports, '80,443,8000-8100')
  form.document.ports = ' \n '
  assert.throws(() => generationPayload(form), { message: tr('请检查并手动填写目标端口。') })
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
