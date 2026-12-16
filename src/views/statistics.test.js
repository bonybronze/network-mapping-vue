import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'
import { computed, ref } from 'vue'
import { compileScript, parse } from 'vue/compiler-sfc'
import * as statistics from '../utils/statistics.js'
import * as systemTime from '../i18n/time.js'
import { i18n, tr } from '../i18n/index.js'

const { descriptor } = parse(readFileSync(new URL('./statistics.vue', import.meta.url), 'utf8'))
const ast = compileScript(descriptor, { id: 'statistics-select-test' }).scriptSetupAst
const code = ast.filter(node => node.type === 'ImportDeclaration').reverse()
  .reduce((source, node) => source.slice(0, node.start) + source.slice(node.end), descriptor.scriptSetup.content)

function createExportPanel(response) {
  const requests = [], downloads = []
  const panel = vm.runInNewContext(`${code}\n;({exportData,result,applied,fingerprint,filters,display,search})`, {
    ...statistics, ...systemTime, computed, ref, tr, locale: ref('zh-CN'), Blob,
    useId: () => 'fixture', watch: () => {}, onMounted: () => {}, onBeforeUnmount: () => {},
    http: { post: async (url, body) => { requests.push({ url, body }); return { data: response } } },
    downloadBlob: (blob, filename) => downloads.push({ blob, filename }),
  })
  panel.filters.value.data_type = 'port'
  panel.filters.value.group_by = 'port'
  panel.applied.value = panel.fingerprint.value
  return { ...panel, requests, downloads }
}

function portStatistics(count, rows, extra = {}) {
  return {
    success: true,
    meta: { data_type: 'port', group_by: 'port', metrics: ['count'], generated_at: `2026-12-16T10:00:${count}Z` },
    data: { summary: { count, categories: rows.length }, rows, ...extra },
  }
}

test('full paginated JSON export keeps fresh summary, metadata and rows together', async () => {
  const fresh = portStatistics(30, [{ label: '443', count: 20 }, { label: '80', count: 10 }], { query_marker: 'fresh' })
  const panel = createExportPanel(fresh)
  const previous = portStatistics(10, [{ label: '443', count: 10 }], { pagination: { page: 2, total: 5 }, chart_rows: [{ label: '443', count: 10 }] })
  panel.result.value = statistics.enrichStatistics(previous)
  panel.search.value = '443'
  await panel.exportData('json')
  assert.equal(panel.requests.length, 1)
  assert.equal(panel.requests[0].body.page, undefined)
  assert.equal(panel.requests[0].body.search, undefined)
  assert.equal(panel.downloads.length, 1)
  const exported = JSON.parse(await panel.downloads[0].blob.text())
  assert.deepEqual(exported.data, statistics.enrichStatistics(fresh).data)
  assert.equal(exported.meta.generated_at, fresh.meta.generated_at)
  assert.equal(exported.data.pagination, undefined)
  assert.equal(exported.data.chart_rows, undefined)
  assert.equal(exported.export.scope, 'full')
  assert.equal(panel.result.value.data.summary.count, 10)
  assert.equal(panel.result.value.data.pagination.page, 2)
})

test('chart JSON export keeps its displayed snapshot without requesting full data', async () => {
  const panel = createExportPanel(null)
  const current = portStatistics(30, [{ label: '443', count: 20 }], { pagination: { page: 1 }, chart_rows: [{ label: '443', count: 20 }, { label: '80', count: 10 }] })
  panel.result.value = statistics.enrichStatistics(current)
  panel.display.value.top = 1
  await panel.exportData('json', 'chart')
  const exported = JSON.parse(await panel.downloads[0].blob.text())
  assert.equal(panel.requests.length, 0)
  assert.deepEqual(exported.data.summary, statistics.enrichStatistics(current).data.summary)
  assert.deepEqual(exported.data.rows.map(row => [row.label, row.count]), [['443', 20], [tr('其他'), 10]])
  assert.equal(exported.meta.generated_at, current.meta.generated_at)
  assert.equal(exported.export.scope, 'chart')
})

test('chart drill-down ignores aggregate rows in both languages and accepts real Other categories', () => {
  const panel = vm.runInNewContext(`${code}\n;({selectRow,detailRow,loading})`, {
    ...statistics, ...systemTime, computed, ref, tr, useId: () => 'fixture', watch: () => {}, onMounted: () => {}, onBeforeUnmount: () => {},
  })
  assert.match(descriptor.template.content, /@select="selectRow"/)
  const oldLocale = i18n.global.locale.value
  try {
    for (const locale of ['en', 'zh-CN']) {
      i18n.global.locale.value = locale
      const rows = statistics.chartRows([{ label: 'ssh', count: 5 }, { label: 'http', count: 2 }], { data_type: 'service', group_by: 'service' }, 1)
      panel.detailRow.value = null
      panel.selectRow(rows[1])
      assert.equal(panel.detailRow.value, null)
      for (const label of ['Other', '其他', 'ssh']) {
        panel.selectRow({ label, count: 1 })
        assert.equal(panel.detailRow.value.label, label)
      }
      panel.detailRow.value = null
      panel.loading.value = true
      panel.selectRow(rows[0])
      assert.equal(panel.detailRow.value, null)
      panel.loading.value = false
    }
  } finally { i18n.global.locale.value = oldLocale }
})
