import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const source = readFileSync(new URL('./useUnsavedChanges.js', import.meta.url), 'utf8')
  .replace(/^import .*\n/gm, '').replace('export function', 'function')
function setup(choice, save = dirty => { dirty.value = false }) {
  let guard, asks = 0, saves = 0
  const dirty = { value: true }
  const context = vm.createContext({
    unref: value => value?.value ?? value, onMounted() {}, onBeforeUnmount() {},
    onBeforeRouteLeave: fn => { guard = fn }, tr: text => text, console,
  })
  vm.runInContext(`${source}; this.useUnsavedChanges = useUnsavedChanges`, context)
  context.useUnsavedChanges(dirty, async () => { saves++; return save(dirty) }, { value: { ask: async options => {
    asks++
    assert.ok(options.discardText)
    assert.ok(options.cancelText)
    return choice
  } } })
  return { leave: () => guard(), counts: () => ({ asks, saves }), dirty }
}
test('discard and cancel settle in a single prompt without saving', async () => {
  for (const [choice, expected] of [['discard', true], [false, false]]) {
    const state = setup(choice)
    assert.equal(await state.leave(), expected)
    assert.deepEqual(state.counts(), { asks: 1, saves: 0 })
  }
})
test('save leaves only after a successful save clears dirty state', async () => {
  const saved = setup(true, dirty => { dirty.value = false; return true })
  assert.equal(await saved.leave(), true)
  assert.deepEqual(saved.counts(), { asks: 1, saves: 1 })
  for (const save of [() => false, () => true, () => { throw Error('save failed') }]) {
    assert.equal(await setup(true, save).leave(), false)
  }
})
test('clean pages leave without prompting', async () => {
  const state = setup(false)
  state.dirty.value = false
  assert.equal(await state.leave(), true)
  assert.deepEqual(state.counts(), { asks: 0, saves: 0 })
})
