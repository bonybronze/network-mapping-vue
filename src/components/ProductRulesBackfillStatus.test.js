import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'
import { computed, reactive, ref, watch } from 'vue'
import { compileScript, parse } from 'vue/compiler-sfc'
import { i18n, tr } from '../i18n/index.js'

const { descriptor } = parse(readFileSync(new URL('./ProductRulesBackfillStatus.vue', import.meta.url), 'utf8'))
const compiled = compileScript(descriptor, { id: 'product-rules-backfill-status-test' })
const source = compiled.scriptSetupAst.filter(node => node.type === 'ImportDeclaration').reverse()
  .reduce((code, node) => code.slice(0, node.start) + code.slice(node.end), descriptor.scriptSetup.content)

function mountStatus({ backfill = null, revision = 10, post }) {
  i18n.global.locale.value = 'zh-CN'
  const props = reactive({ backfill, revision })
  const emitted = []
  const component = vm.runInNewContext(
    `${source}\n;({ visible, isFailed, isRetrying, isPaused, badgeClass, badgeLabel, modeText, timeRangeText, runAction, actionError })`,
    {
      computed, ref, watch, tr,
      formatDate: (v) => (typeof v?.toISOString === 'function' ? v.toISOString().slice(0, 10) : String(v).slice(0, 10)),
      formatDateTime: (v) => String(v),
      defineProps: () => props,
      defineEmits: () => (event, payload) => emitted.push([event, payload]),
      defineExpose: () => {},
      onBeforeUnmount: () => {},
      setTimeout: () => 0,
      clearTimeout: () => {},
      http: { post },
    },
  )
  return { props, component, emitted }
}

test('product rules backfill badge visibility and status styling', () => {
  const { props, component } = mountStatus({ post: async () => ({ data: { success: true } }) })
  assert.equal(component.visible.value, false)

  props.backfill = { status: 'completed', revision: 10, mode: 'existing' }
  assert.equal(component.visible.value, false)

  props.backfill = {
    status: 'running',
    revision: 10,
    mode: 'existing',
    start_at: '2026-12-01T00:00:00Z',
    end_at: '2026-12-21T00:00:00Z',
    progress_percent: 50,
    processed: 120,
    updated: 8,
  }
  assert.equal(component.visible.value, true)
  assert.equal(component.badgeClass.value, 'badge-info')
  assert.match(component.badgeLabel.value, /50%/)
  assert.equal(component.timeRangeText.value, '2026-12-01 至 2026-12-20')

  props.backfill = { status: 'queued', revision: 10, mode: 'all', last_error: 'ES timeout', attempts: 2 }
  assert.equal(component.visible.value, true)
  assert.equal(component.isRetrying.value, true)
  assert.equal(component.badgeClass.value, 'badge-warning')

  props.backfill = { status: 'failed', revision: 10, mode: 'all', last_error: 'fatal error', attempts: 5 }
  assert.equal(component.visible.value, true)
  assert.equal(component.isFailed.value, true)
  assert.equal(component.badgeClass.value, 'badge-error')
})

test('product rules backfill restart and cancel invoke endpoints and emit updated payload', async () => {
  const calls = []
  const { component, emitted } = mountStatus({
    backfill: { status: 'failed', revision: 10, run_id: 'run-1', mode: 'existing' },
    revision: 10,
    post: async (url, body) => {
      calls.push([url, body])
      return { data: { success: true, data: { revision: 10, backfill: { status: url.endsWith('/restart') ? 'queued' : 'cancelled' } } } }
    },
  })

  await component.runAction('restart')
  assert.equal(calls[0][0], '/api/product-rules/backfill/restart')
  assert.deepEqual({ ...calls[0][1] }, { revision: 10, run_id: 'run-1' })
  assert.equal(emitted[0][0], 'updated')
  assert.equal(emitted[0][1].backfill.status, 'queued')

  await component.runAction('cancel')
  assert.equal(calls[1][0], '/api/product-rules/backfill/cancel')
  assert.deepEqual({ ...calls[1][1] }, { revision: 10, run_id: 'run-1' })
  assert.equal(emitted[1][0], 'updated')
  assert.equal(emitted[1][1].backfill.status, 'cancelled')
})
