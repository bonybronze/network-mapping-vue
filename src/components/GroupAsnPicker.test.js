import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import { readFileSync } from 'node:fs'
import { asnBatch, asnValues, canonicalAsn } from '../utils/asnGroups.js'

const source = readFileSync(new URL('./GroupAsnPicker.vue', import.meta.url), 'utf8')
const actions = source.slice(source.indexOf('function add('), source.indexOf('watch(search,'))
function setup(get = async () => ({ data: { items: [], has_more: false } })) {
  const props = { modelValue: '', disabled: false }, events = []
  const context = vm.createContext({
    props, events, asnBatch, asnValues, canonicalAsn, AbortController,
    values: { get value() { return asnValues(props.modelValue) } },
    batch: { get value() { return asnBatch(context.search.value) } },
    search: { value: '' }, items: { value: [] }, loading: { value: false },
    error: { value: '' }, entryError: { value: '' }, resultQuery: { value: '' },
    offset: { value: 0 }, hasMore: { value: false },
    selectedSearch: { value: { query: '', numbers: [] } },
    sequence: 0, controller: null, disposed: false, focused: { value: true }, loaded: { value: false },
    http: { get }, groupData: response => response.data, groupError: error => error.message,
    tr: text => text,
    emit: (event, value) => { events.push([event, value]); props.modelValue = value },
  })
  vm.runInContext(`${actions}; this.actions = { add, selectAsn, remove, selectFirst, commitPending, load }`, context)
  return { context, props, events, ...context.actions }
}

test('searching by an AS name adds only the canonical number, with duplicate aliases removed', () => {
  const state = setup()
  Object.assign(state.context.search, { value: 'cloudflare' })
  state.context.resultQuery.value = 'cloudflare'
  assert.equal(state.selectAsn({ asn: 13335, name: 'Cloudflare, Inc.' }), true)
  assert.equal(state.props.modelValue, '13335')
  state.context.search.value = 'CLOUDFLARENET'; state.context.resultQuery.value = 'CLOUDFLARENET'
  state.selectAsn({ asn: 'AS13335', name: 'CLOUDFLARENET' })
  assert.equal(state.props.modelValue, '13335')
  state.remove('13335')
  assert.equal(state.props.modelValue, '')
})

test('manual/bulk ASNs can be committed without search; unselected names block saving', () => {
  const state = setup()
  state.context.search.value = 'as0013335, 13335\nAS15169 4294967295'
  assert.equal(state.commitPending(), true)
  assert.equal(state.props.modelValue, '13335\n15169\n4294967295')
  state.context.search.value = 'an organization name'
  assert.equal(state.commitPending(), false)
  assert.equal(state.props.modelValue, '13335\n15169\n4294967295')
  assert.ok(state.context.entryError.value)
  state.context.search.value = 'AS4294967296'
  assert.equal(state.commitPending(), false)
  state.props.modelValue = Array.from({ length: 2000 }, (_, index) => String(index + 1)).join('\n')
  assert.equal(state.add(['99999']), false)
  assert.equal(asnValues(state.props.modelValue).length, 2000)
})

test('selecting multiple matches preserves the query, page and results without another request', async () => {
  let requests = 0
  const matches = [{ asn: 13335, name: 'Example one' }, { asn: 15169, name: 'Example two' }]
  const state = setup(async () => { requests++; return { data: { items: matches, has_more: true } } })
  state.context.search.value = 'Example'
  await state.load(20)
  assert.equal(state.selectAsn(matches[0]), true)
  assert.equal(state.selectAsn(matches[1]), true)
  assert.equal(state.context.search.value, 'Example')
  assert.equal(state.context.items.value, matches)
  assert.equal(state.context.offset.value, 20)
  assert.equal(state.context.hasMore.value, true)
  assert.equal(requests, 1)
  assert.equal(state.commitPending(), true)
  assert.equal(state.props.modelValue, '13335\n15169')
  state.remove('15169')
  assert.equal(state.commitPending(), true)
  state.remove('13335')
  assert.equal(state.commitPending(), false)
})

test('saving a selected numeric-prefix result does not add the prefix as an ASN', () => {
  const state = setup()
  state.context.search.value = '13'; state.context.resultQuery.value = '13'
  assert.equal(state.selectAsn({ asn: 13335, name: 'Cloudflare' }), true)
  assert.equal(state.commitPending(), true)
  assert.equal(state.props.modelValue, '13335')
  state.context.search.value = 'a new name'
  assert.equal(state.commitPending(), false)
})

test('late responses cannot replace a newer query or add its stale result', async () => {
  const finish = []
  const state = setup(() => new Promise(resolve => finish.push(resolve)))
  state.context.search.value = 'old'; const first = state.load()
  state.context.search.value = 'new'; const second = state.load()
  finish[1]({ data: { items: [{ asn: 15169, name: 'New' }], has_more: false } }); await second
  finish[0]({ data: { items: [{ asn: 13335, name: 'Old' }], has_more: false } }); await first
  assert.equal(state.context.items.value[0].asn, 15169)
  state.context.search.value = 'another query'
  assert.equal(state.selectAsn({ asn: 15169, name: 'New' }), false)
  assert.equal(state.props.modelValue, '')
})

test('blank search loads recommendations, bulk search skips the API, and errors still allow manual numbers', async () => {
  let requests = 0
  const state = setup(async () => { requests++; throw new Error('missing mmdb') })
  await state.load()
  state.context.search.value = 'AS123, AS456'; await state.load()
  assert.equal(requests, 1)
  state.context.search.value = 'AS13335'; await state.load()
  assert.equal(state.context.error.value, 'missing mmdb')
  assert.equal(state.commitPending(), true)
  assert.equal(state.props.modelValue, '13335')
})

test('only ASN values, never names, are accepted as direct ASN input', () => {
  for (const value of ['AS13335', 'as0013335', '13335']) assert.equal(canonicalAsn(value), '13335')
  for (const value of ['Cloudflare', 'AS0', '-1', '+1', '1e3', '4294967296']) assert.equal(canonicalAsn(value), null)
  assert.deepEqual(asnValues('AS123,123\ninvalid'), ['123', 'invalid'])
})
