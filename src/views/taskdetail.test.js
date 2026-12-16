import { tr, i18n } from '../i18n/index.js'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'
import { computed, ref } from 'vue'
import { compileScript, parse } from 'vue/compiler-sfc'
import { isProjectionPending, projectionMessage } from '../utils/projectionStatus.js'

const { descriptor } = parse(readFileSync(new URL('./taskdetail.vue', import.meta.url), 'utf8'))
const compiled = compileScript(descriptor, { id: 'task-detail-refresh-test' })
const source = compiled.scriptSetupAst.filter(node => node.type === 'ImportDeclaration')
  .reverse().reduce((code, node) => code.slice(0, node.start) + code.slice(node.end), descriptor.scriptSetup.content)

function taskResponse(webStatus, osStatus = 'identified', status = 'succeeded', projection = 'ready') {
  return { data: { success: true, data: {
    task_status: status, selected_execution_id: 'selected-execution',
    executions: [{ execution_id: 'selected-execution', status, projection_status: projection }],
    results: [{ ip: '192.0.2.1', ports: [{ port: 443, web: webStatus ? { status: webStatus } : null, os: { status: osStatus } }] }],
  } } }
}

function createPage(responses) {
  const requests = []
  let dispose, observation
  const timers = new Map()
  const document = { hidden: false }
  const delays = []
  let timerId = 0
  const page = localizedVm(`${source}\n;({ loadTask, task, selectedExecutionId })`, {
    computed, ref, inject: () => ref(null), isProjectionPending, projectionMessage,
    useRoute: () => ({ params: { taskid: 'task-id' } }), useRouter: () => ({}),
    watch: () => {}, onBeforeUnmount: callback => { dispose = callback },
    useResourceEvents: (url, refresh, options) => { observation = { url, refresh, options } },
    http: { get: async (url, options) => { requests.push({ url, options }); const response = responses.shift(); return typeof response === 'function' ? response() : response } },
    console, document,
    setTimeout: (callback, delay) => {
      const id = ++timerId
      delays.push(delay)
      timers.set(id, () => { timers.delete(id); return callback() })
      return id
    },
    clearTimeout: id => timers.delete(id),
  })
  return { ...page, observation, requests, timers, delays, document, dispose: () => dispose() }
}

test('running tasks poll without SSE and stop when complete', async () => {
  const page = createPage([taskResponse('pending', 'pending', 'running'), taskResponse('identified')])
  assert.equal(page.observation, undefined)
  await page.loadTask()
  assert.equal(page.timers.size, 1)
  await [...page.timers.values()][0]()
  await new Promise(resolve => setTimeout(resolve, 0))
  assert.equal(page.requests.length, 2)
  assert.equal(page.timers.size, 0)
  page.dispose()
})

test('completed tasks without pending enrichment do not schedule automatic refresh', async () => {
  const page = createPage([taskResponse('identified')])
  await page.loadTask()
  assert.equal(page.timers.size, 0)
  page.dispose()
})

test('completed and partial tasks keep refreshing until projection and Web/OS enrichment finish', async () => {
  for (const status of ['succeeded', 'partial']) {
    const responses = ['pending', 'running', 'retrying'].map(projection => taskResponse('identified', 'identified', status, projection))
    responses.push(taskResponse('pending', 'identified', status), taskResponse('identified', 'pending', status), taskResponse('identified', 'identified', status))
    const page = createPage(responses)
    await page.loadTask()
    for (let i = 0; i < 5; i++) {
      assert.equal(page.timers.size, 1)
      await [...page.timers.values()][0]()
    }
    assert.equal(page.requests.length, 6)
    assert.equal(page.timers.size, 0)
    assert.ok(page.delays.every(delay => delay === 10000))
    assert.equal(page.requests.at(-1).options.params.page_size, 20)
    assert.equal(page.requests.at(-1).options.params.execution_id, 'selected-execution')
    page.dispose()
  }
})

test('missing enrichment and terminal identification outcomes do not cause endless polling', async () => {
  for (const web of [null, 'not_web', 'unsupported', 'partial', 'identified']) {
    const page = createPage([taskResponse(web, 'unknown')])
    await page.loadTask()
    assert.equal(page.timers.size, 0)
    page.dispose()
  }
})

test('pending enrichment skips hidden-page requests and cancels its timer on unmount', async () => {
  const page = createPage([taskResponse('pending'), taskResponse('identified')])
  await page.loadTask()
  page.document.hidden = true
  await [...page.timers.values()][0]()
  assert.equal(page.requests.length, 1)
  assert.equal(page.timers.size, 1)
  page.document.hidden = false
  await [...page.timers.values()][0]()
  assert.equal(page.requests.length, 2)
  assert.equal(page.timers.size, 0)
  page.dispose()

  const pending = createPage([taskResponse('pending')])
  await pending.loadTask()
  const callback = [...pending.timers.values()][0]
  pending.dispose()
  assert.equal(pending.timers.size, 0)
  await callback()
  assert.equal(pending.requests.length, 1)
})

test('manual refresh replaces the pending timer without overlapping polling requests', async () => {
  let release
  const page = createPage([taskResponse('pending'), () => new Promise(resolve => { release = resolve })])
  await page.loadTask()
  const refresh = page.loadTask()
  assert.equal(page.timers.size, 0)
  release(taskResponse('pending'))
  await refresh
  assert.equal(page.timers.size, 1)
  page.dispose()
})

test('late responses cannot replace a newer selected execution', async () => {
  let release
  const older = taskResponse('pending')
  const newer = taskResponse('identified')
  newer.data.data.selected_execution_id = 'new-execution'
  const page = createPage([() => new Promise(resolve => { release = resolve }), newer])
  const first = page.loadTask()
  await page.loadTask()
  release(older); await first
  assert.equal(page.selectedExecutionId.value, 'new-execution')
  assert.equal(page.task.value.results[0].ports[0].web.status, 'identified')
  page.dispose()
})

test('unmount ignores in-flight responses and future refresh callbacks', async () => {
  let release
  const page = createPage([() => new Promise(resolve => { release = resolve })])
  const request = page.loadTask()
  page.dispose()
  release(taskResponse('pending')); await request
  assert.equal(page.task.value, null)
  await page.loadTask()
  assert.equal(page.requests.length, 1)
})

// Existing business fixtures select Chinese explicitly; locale behavior has its own tests.
function localizedVm(code, context, options) {
  i18n.global.locale.value = 'zh-CN'
  return vm.runInNewContext(code, { tr, ...context }, options)
}
