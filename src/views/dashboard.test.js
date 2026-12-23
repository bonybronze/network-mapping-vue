import assert from 'node:assert/strict'
import test from 'node:test'
import vm from 'node:vm'
import { readFileSync } from 'node:fs'
import { computed, ref, watch } from 'vue'
import { compileScript, parse } from 'vue/compiler-sfc'

const { descriptor } = parse(readFileSync(new URL('./dashboard.vue', import.meta.url), 'utf8'))
const compiled = compileScript(descriptor, { id: 'dashboard-events-test' })
const source = compiled.scriptSetupAst.filter(n => n.type === 'ImportDeclaration').reverse().reduce((s, n) => s.slice(0, n.start) + s.slice(n.end), descriptor.scriptSetup.content)
function page(admin = true, get) {
  const requestOptions = []
  const observations = [], requests = [], disposers = [], isAdmin = ref(admin)
  const state = vm.runInNewContext(`${source}\n;({systemData, dashboardData, isFirstLoad, fetchSystemData, taskPage, taskPageSize, displayTaskPageSize, taskCardRef, taskTableWrapRef, taskList, changeTaskPage, computeAdaptiveTaskPageSize, syncTaskPageSize})`, {
    computed, ref, watch, nextTick: fn => fn(), inject: () => isAdmin, defineAsyncComponent: () => ({}),
    useChartTheme: value => value, timeSettings: {}, tr: value => value, crypto: globalThis.crypto,
    useResourceEvents: (url, refresh, options) => observations.push({ url, refresh, options }),
    http: { get: async (url, options) => { requests.push(url); requestOptions.push(options); if (get) return get(url, options); return { data: { total_c: 0, status_item: [], system_info: {} } } } },
    onBeforeUnmount: fn => disposers.push(fn), onMounted: () => {},
    getComputedStyle: el => el?.__style || {},
    setTimeout, clearTimeout,
  })
  return { ...state, isAdmin, observations, requests, requestOptions, dispose: () => disposers.forEach(fn => fn()) }
}

test('dashboard uses sampler snapshots directly without starting HTTP resource polling', async () => {
  const p = page()
  const stream = p.observations[0]
  assert.equal(stream.url(), '/api/data/system-data/events')
  stream.options.snapshot({ total_c: 1, status_item: [{ cpu: { cpu_usage: 12 } }] })
  assert.equal(p.systemData.value.status_item[0].cpu.cpu_usage, 12)
  assert.equal(p.isFirstLoad.value, false)
  assert.equal(p.requests.length, 0)
  stream.options.snapshot({ total_c: 1, status_item: [{ cpu: { cpu_usage: 27 } }] })
  assert.equal(p.systemData.value.status_item[0].cpu.cpu_usage, 27)
  await stream.refresh()
  assert.deepEqual(p.requests, ['/api/data/system-data'])
  p.dispose()
  stream.options.snapshot({ total_c: 99 })
  assert.equal(p.systemData.value.total_c, 0)
})

test('ordinary dashboard users never subscribe to system resource details', () => {
  const p = page(false)
  assert.equal(p.observations[0].url(), null)
  assert.equal(p.observations[1].url, '/api/dashboard/overview/events')
  p.dispose()
})


test('a late fallback HTTP response cannot replace a newer resource snapshot', async () => {
  let complete
  const p = page(true, () => new Promise(resolve => { complete = resolve }))
  const pending = p.observations[0].refresh()
  p.observations[0].options.snapshot({ total_c: 1, status_item: [{ create_at: 20 }] })
  complete({ data: { total_c: 1, status_item: [{ create_at: 10 }] } })
  await pending
  assert.equal(p.systemData.value.status_item[0].create_at, 20)
  p.dispose()
})


test('dashboard task pages retain selection on events and omit empty tooltips', async () => {
  let shrink = false
  const p = page(true, (url, options) => {
    const current = shrink ? 1 : options.params.tasks_page
    return { data: { success: true, data: { current_tasks: [{ task_id: `page-${current}`, scanner: null, target: [], remark: null }], current_tasks_pagination: { page: current, total_pages: shrink ? 1 : 4 } } } }
  })
  await p.observations[1].refresh()
  await p.changeTaskPage(2)
  assert.equal(p.requestOptions.at(-1).params.tasks_page, 2)
  assert.equal(p.requestOptions.at(-1).params.tasks_page_size, 5)
  assert.equal(p.taskList.value[0].taskid, 'page-2')
  assert.equal(p.taskList.value[0].scannerIdTip, false)
  assert.equal(p.taskList.value[0].targetTip, false)
  assert.equal(p.taskList.value[0].remarkTip, false)
  await p.observations[1].refresh()
  assert.equal(p.taskPage.value, 2)
  shrink = true
  await p.observations[1].refresh()
  assert.equal(p.taskPage.value, 1)
  p.dispose()
})

test('dashboard task page size adapts to card height and clamps bounds', async () => {
  const p = page(true, (url, options) => ({
    data: {
      success: true,
      data: {
        current_tasks: [],
        current_tasks_pagination: { page: options.params.tasks_page, page_size: options.params.tasks_page_size, total_pages: 3 },
      },
    },
  }))
  assert.equal(p.computeAdaptiveTaskPageSize(0, 40, 44), 5)
  assert.equal(p.computeAdaptiveTaskPageSize(50, 40, 44), 1)
  assert.equal(p.computeAdaptiveTaskPageSize(520, 40, 48), 10)
  assert.equal(p.computeAdaptiveTaskPageSize(5000, 40, 44), 50)

  p.taskCardRef.value = { __style: { position: 'absolute' } }
  p.taskTableWrapRef.value = {
    clientHeight: 520,
    __style: {},
    querySelector: selector => selector === 'thead' ? { offsetHeight: 40 } : { offsetHeight: 48 },
  }
  p.syncTaskPageSize({ immediate: true })
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(p.taskPageSize.value, 10)
  assert.equal(p.requestOptions.at(-1).params.tasks_page_size, 10)
  assert.equal(p.displayTaskPageSize.value, 10)
  p.dispose()
})
