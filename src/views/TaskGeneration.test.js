import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import { generationDefaults, generationForm } from '../utils/taskGeneration.js'

const source = readFileSync(new URL('./TaskGeneration.vue', import.meta.url), 'utf8')
const actions = source.slice(source.indexOf('async function discardEditor()'), source.indexOf('async function savePolicy('))
function setup({ get = async () => ({ data: { data: { defaultScanPorts: '443' } } }), choice = false, saved = true } = {}) {
  let saves = 0, notifications = 0
  const context = vm.createContext({
    disposed: false, editorOpenVersion: 0, previewVersion: 0,
    saving: { value: false }, editor: { value: null }, editorDirty: { value: false },
    advanced: { value: false }, defaults: { value: generationDefaults },
    preview: { value: null }, previewError: { value: '' }, editorSaved: { value: '' },
    http: { get }, generationForm, tr: text => text,
    notify: () => { notifications++ },
    confirmDialog: { value: { ask: async options => {
      assert.ok(options.confirmText)
      assert.ok(options.discardText)
      assert.ok(options.cancelText)
      return choice
    } } },
    savePolicy: async () => { saves++; return saved },
  })
  vm.runInContext(`${actions}; this.actions = { edit, discardEditor }`, context)
  return { context, ...context.actions, counts: () => ({ saves, notifications }) }
}
const existing = { id: 'saved', revision: 2, name: 'Saved policy', document: { ...generationDefaults, cidrs: ['192.0.2.0/24'] } }

test('late defaults success or failure cannot replace a newer edited policy', async () => {
  for (const failed of [false, true]) {
    let settle
    const state = setup({ get: () => new Promise((resolve, reject) => { settle = () => failed ? reject(Error('offline')) : resolve({ data: { data: { defaultScanPorts: '80' } } }) }) })
    const pending = state.edit()
    await state.edit(existing)
    state.context.editor.value.name = 'Keep this draft'
    state.context.editorDirty.value = true
    settle()
    await pending
    assert.equal(state.context.editor.value.id, 'saved')
    assert.equal(state.context.editor.value.name, 'Keep this draft')
    assert.equal(state.counts().notifications, 0)
  }
})

test('closing or disposing invalidates a pending editor opening', async () => {
  for (const dispose of [false, true]) {
    let finish
    const state = setup({ get: () => new Promise(resolve => { finish = () => resolve({ data: { data: { defaultScanPorts: '443' } } }) }) })
    const pending = state.edit()
    if (dispose) state.context.disposed = true
    else await state.discardEditor()
    finish()
    await pending
    assert.equal(state.context.editor.value, null)
  }
})

test('dirty editor closes only after discard or a successful save', async () => {
  for (const [choice, saved, closes, saves] of [[false, true, false, 0], ['discard', true, true, 0], [true, false, false, 1], [true, true, true, 1]]) {
    const state = setup({ choice, saved })
    await state.edit(existing)
    state.context.editor.value.name = 'Unsaved draft'
    state.context.editorDirty.value = true
    assert.equal(await state.discardEditor(), closes)
    assert.equal(state.context.editor.value === null, closes)
    if (!closes) assert.equal(state.context.editor.value.name, 'Unsaved draft')
    assert.equal(state.counts().saves, saves)
  }
})
