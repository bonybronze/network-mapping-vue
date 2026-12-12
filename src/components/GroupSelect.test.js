import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import { readFileSync } from 'node:fs'

const source = readFileSync(new URL('./GroupSelect.vue', import.meta.url), 'utf8')
const actions = source.slice(source.indexOf('async function resolveSelection()'), source.indexOf('watch(() => [props.kind'))
function setup(post) {
  const events = []
  const context = vm.createContext({
    disposed: false, resolveSequence: 0,
    resolved: { value: null }, selectionError: { value: '' }, resolving: { value: false },
    selectedNames: { value: new Map() },
    props: { kind: 'asn', modelValue: ['a'] },
    http: { post }, groupData: response => response.data, groupError: error => error.message,
    emit: (...args) => events.push(args),
  })
  vm.runInContext(`${actions}; this.resolve = resolveSelection`, context)
  return { context, events, resolve: context.resolve }
}
test('late resolution cannot publish contents for an older selection', async () => {
  const finish = []
  const state = setup(() => new Promise(resolve => finish.push(resolve)))
  const first = state.resolve()
  state.context.props.modelValue = ['b']
  const second = state.resolve()
  finish[1]({ data: { groups: [{ id: 'b', name: 'New' }], values: [456] } })
  await second
  finish[0]({ data: { groups: [{ id: 'a', name: 'Old' }], values: [123] } })
  await first
  assert.deepEqual(state.context.resolved.value.values, [456])
  assert.equal(state.events.length, 1)
  assert.equal(state.context.selectedNames.value.has('a'), false)
})
test('an unavailable group invalidates the whole preview and clearing a selection emits no contents', async () => {
  const state = setup(async () => { throw new Error('missing group') })
  state.context.resolved.value = { values: [123] }
  assert.equal(await state.resolve(), null)
  assert.equal(state.context.resolved.value, null)
  assert.equal(state.context.selectionError.value, 'missing group')
  state.context.props.modelValue = []
  assert.equal(await state.resolve(), null)
  assert.deepEqual(state.events, [['resolved', null], ['resolved', null]])
})
