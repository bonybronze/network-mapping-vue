import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import { readFileSync } from 'node:fs'
import { ipBatch, ipValues } from '../utils/ipEntries.js'
const source = readFileSync(new URL('./IpGroupInput.vue', import.meta.url), 'utf8')
const actions = source.slice(source.indexOf('function addEntries('), source.indexOf('watch(search,'))
function setup(get = async () => ({ data: { items: [], has_more: false } })) {
  const props = { modelValue: '', groupIds: [], disabled: false, maximumEntries: 64, maximumGroups: 50, allowGroups: true }
  const context = vm.createContext({
    props, ipBatch, ipValues, AbortController, known: { value: new Map() },
    values: { get value() { return ipValues(props.modelValue) } },
    search: { value: '' }, batch: { get value() { return ipBatch(context.search.value) } },
    canSearch: { get value() { return props.allowGroups && context.search.value.trim().length <= 80 && (ipBatch(context.search.value)?.length || 0) <= 1 } },
    items: { value: [] }, loading: { value: false }, error: { value: '' }, entryError: { value: '' },
    selectedSearch: { value: { query: '', ids: [] } }, resultQuery: { value: '' }, offset: { value: 0 }, hasMore: { value: false },
    disposed: false, sequence: 0, controller: null,
    emit: (event, value) => { if (event === 'update:modelValue') props.modelValue = value; if (event === 'update:groupIds') props.groupIds = Array.from(value) },
    http: { get }, groupData: response => response.data, groupError: error => error.message, tr: text => text,
  })
  vm.runInContext(`${actions}; this.actions = { addEntries, choose, remove, commitPending, enter, load }`, context)
  return { props, context, ...context.actions }
}
test('single IP and CIDR entry, batch, canonical deduplication, invalid and limit handling', () => {
  const state = setup()
  assert.equal(state.addEntries(['192.0.2.8', '192.0.2.8/32', '2001:db8::1/64']), true)
  assert.equal(state.props.modelValue, '192.0.2.8/32\n2001:db8::/64')
  assert.equal(state.addEntries(['not-an-ip']), false)
  state.props.maximumEntries = 2
  assert.equal(state.addEntries(['198.51.100.8']), false)
  state.remove('ip:192.0.2.8/32')
  assert.equal(state.props.modelValue, '2001:db8::/64')
})
test('group selection stores references, preserves the query and page, and can be saved or removed', async () => {
  let requests = 0
  const state = setup(async () => { requests++; return { data: { items: [{ id: 'one', name: 'Office', kind: 'ip' }, { id: 'two', name: 'Office IPv6', kind: 'ip' }], has_more: true } } })
  state.context.search.value = 'Office'; await state.load(10)
  assert.equal(state.choose(state.context.items.value[0]), true)
  assert.equal(state.choose(state.context.items.value[1]), true)
  assert.equal(state.context.search.value, 'Office'); assert.equal(state.context.offset.value, 10); assert.equal(requests, 1)
  assert.deepEqual(state.props.groupIds, ['one', 'two']); assert.equal(state.props.modelValue, '')
  assert.equal(state.commitPending(), true)
  state.remove('group:one'); state.remove('group:two')
  assert.equal(state.commitPending(), false)
  state.context.search.value = '192.0.2.8/24'
  assert.equal(state.commitPending(), true); assert.equal(state.props.modelValue, '192.0.2.0/24')
})
test('stale results cannot replace the current page or be selected and missing group API still permits manual input', async () => {
  const resolve = []
  const state = setup(() => new Promise(done => resolve.push(done)))
  state.context.search.value = 'old'; const old = state.load()
  state.context.search.value = 'new'; const next = state.load()
  resolve[1]({ data: { items: [{ id: 'two', name: 'new', kind: 'ip' }], has_more: false } }); await next
  resolve[0]({ data: { items: [{ id: 'one', name: 'old', kind: 'ip' }], has_more: false } }); await old
  assert.equal(state.context.items.value[0].id, 'two')
  state.context.search.value = 'different'; assert.equal(state.choose({ id: 'two' }), false)
  const failed = setup(async () => { throw new Error('unavailable') }); await failed.load()
  assert.equal(failed.addEntries(['::1']), true); assert.equal(failed.props.modelValue, '::1/128')
})
