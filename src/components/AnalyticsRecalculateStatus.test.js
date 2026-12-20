import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'
import { computed, ref, watch } from 'vue'
import { compileScript, parse } from 'vue/compiler-sfc'
import { i18n, tr } from '../i18n/index.js'

const { descriptor } = parse(readFileSync(new URL('./AnalyticsRecalculateStatus.vue', import.meta.url), 'utf8'))
const compiled = compileScript(descriptor, { id: 'recalc-status-test' })
const source = compiled.scriptSetupAst.filter(node => node.type === 'ImportDeclaration').reverse()
  .reduce((code, node) => code.slice(0, node.start) + code.slice(node.end), descriptor.scriptSetup.content)

function mountStatus({ isAdmin = true, get, post }) {
  i18n.global.locale.value = 'zh-CN'
  const emitted = []
  const component = vm.runInNewContext(
    `${source}\n;({ visible, isFailed, badgeClass, badgeLabel, scopeText, task, refresh, runAction, actionError })`,
    {
      computed, ref, watch, tr,
      formatDate: (v) => String(v).slice(0, 10),
      formatDateTime: (v) => String(v),
      defineEmits: () => (event, payload) => emitted.push([event, payload]),
      defineExpose: () => {},
      inject: () => ref(isAdmin),
      onMounted: () => {},
      onBeforeUnmount: () => {},
      setTimeout: () => 0,
      clearTimeout: () => {},
      AbortController: globalThis.AbortController,
      http: { get, post },
    },
  )
  return { component, emitted }
}

test('badge stays hidden when idle and shows info/error states when running or failed', async () => {
  let payload = { status: 'idle', active: false }
  const { component, emitted } = mountStatus({
    get: async () => ({ data: { success: true, data: payload } }),
    post: async () => ({ data: { success: true } }),
  })
  await component.refresh()
  assert.equal(component.visible.value, false)

  payload = { status: 'running', active: true, progress_percent: 45, scope: 'all' }
  await component.refresh()
  assert.equal(component.visible.value, true)
  assert.equal(component.isFailed.value, false)
  assert.equal(component.badgeClass.value, 'badge-info')
  assert.match(component.badgeLabel.value, /45%/)

  payload = { status: 'idle', active: false }
  await component.refresh()
  assert.equal(component.visible.value, false)
  assert.deepEqual(emitted, [['completed', undefined]])

  payload = { status: 'failed', active: false, last_error: 'ES timeout' }
  await component.refresh()
  assert.equal(component.visible.value, true)
  assert.equal(component.isFailed.value, true)
  assert.equal(component.badgeClass.value, 'badge-error')
})

test('cancel and restart buttons invoke endpoints and refresh status', async () => {
  const calls = []
  let payload = { status: 'failed', active: false, last_error: 'boom' }
  const { component } = mountStatus({
    get: async () => ({ data: { success: true, data: payload } }),
    post: async (url) => {
      calls.push(url)
      payload = url.endsWith('/restart')
        ? { status: 'running', active: true, scope: 'all' }
        : { status: 'idle', active: false }
      return { data: { success: true } }
    },
  })
  await component.refresh()
  assert.equal(component.visible.value, true)

  await component.runAction('restart')
  assert.deepEqual(calls, ['/api/analysis/recalculate/restart'])
  assert.equal(component.task.value.status, 'running')

  await component.runAction('cancel')
  assert.deepEqual(calls, ['/api/analysis/recalculate/restart', '/api/analysis/recalculate/cancel'])
  assert.equal(component.visible.value, false)
})
