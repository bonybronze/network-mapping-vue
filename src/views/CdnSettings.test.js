import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'
import { computed, reactive, ref, watch } from 'vue'
import { compileScript, parse } from 'vue/compiler-sfc'

const { descriptor } = parse(readFileSync(new URL('./CdnSettings.vue', import.meta.url), 'utf8'))
const compiled = compileScript(descriptor, { id: 'cdn-settings-test' })
const source = compiled.scriptSetupAst.filter(node => node.type === 'ImportDeclaration')
  .reverse().reduce((code, node) => code.slice(0, node.start) + code.slice(node.end), descriptor.scriptSetup.content)

test('CdnSettings compiles, exposes management tabs and API endpoints, and uses daisyUI v5 layout', () => {
  assert.ok(compiled.content.includes('/api/cdn/datasets'))
  assert.ok(compiled.content.includes('/api/cdn/providers'))
  assert.ok(compiled.content.includes('/api/cdn/rules/all'))
  assert.ok(compiled.content.includes('/api/cdn/rules'))
  assert.ok(compiled.content.includes('/api/cdn/settings'))
  assert.ok(compiled.content.includes('/api/cdn/coverage'))
  assert.ok(compiled.content.includes('/api/cdn/lookup'))
  assert.ok(compiled.content.includes('/api/cdn/rebuild'))
  assert.ok(compiled.content.includes("'header'"))

  const tpl = descriptor.template?.content || ''
  assert.ok(tpl.includes('page-shell'))
  assert.ok(tpl.includes('page-title'))
  assert.ok(tpl.includes('@click="rebuildCdn"'))
  assert.ok(tpl.includes('tabs-border'))
  assert.ok(tpl.includes('<AppAlert'))
  assert.ok(tpl.includes('<CdnRebuildStatus'))
  assert.ok(tpl.includes('lastRebuildLabel'))
  assert.ok(tpl.includes('ref="rebuildDialog"'))
  assert.ok(tpl.includes('cdn-rebuild-dates'))
  assert.ok(tpl.includes('<ConfirmDialog'))
  assert.ok(tpl.includes('<HelpTooltip'))
  assert.ok(tpl.includes('<TablePagination'))
  assert.ok(tpl.includes('<GroupValueInput'))
  assert.ok(tpl.includes('control-row'))
  assert.ok(tpl.includes('cdn-provider-id'))
  assert.ok(tpl.includes('cdn-lookup-headers'))
  assert.ok(!tpl.includes('tabs-bordered'), 'avoid deprecated daisyUI v4 tabs-bordered')
  assert.ok(!tpl.includes('form-control'), 'avoid deprecated daisyUI v4 form-control')
  assert.ok(!tpl.includes('JSON.stringify(ds.diff_summary'), 'render formatted diff_summary instead of raw JSON')
})

const response = data => ({ data: { data } })

function createPage(http) {
  const page = vm.runInNewContext(`${source}
    ;({ loading, rules, ruleQuery, filteredRules, ruleEditorOpen, ruleForm, ruleValueDraft,
      ruleBatchFailure, saveRule, lookupForm, lookupResult, lookupFronting, runLookup, actionKey, alert })
  `, {
    computed, reactive, ref, watch, onMounted: () => {}, http, AbortController,
    tr: (key, args = []) => key.replace(/\{(\d+)\}/g, (_, index) => args[index]),
  })
  page.loading.value = false
  return page
}

test('batch save keeps only unconfirmed values for retry after partial success', async () => {
  const submitted = []
  const page = createPage({
    post: async (url, { values }) => {
      assert.equal(url, '/api/cdn/rules/batch')
      submitted.push([...values])
      if (submitted.length === 1) {
        const created = values.filter(value => value !== 'bad-range')
        return response({ created, failed: [{ value: 'bad-range', message: 'Invalid CIDR' }] })
      }
      if (submitted.length === 2) throw new Error('connection closed')
      return response({ created: [2, 3], failed: [] })
    },
    get: async () => response([{ id: 'custom-1' }]),
  })
  page.ruleEditorOpen.value = true
  page.ruleForm.value = ['192.0.2.0/24', 'bad-range', ...Array.from({ length: 498 }, (_, i) => `entry-${i}`)].join('\n')
  page.ruleValueDraft.value = '198.51.100.0/24'
  await page.saveRule()
  assert.equal(page.ruleEditorOpen.value, true)
  assert.equal(page.ruleForm.value, 'bad-range\n198.51.100.0/24')
  assert.equal(page.ruleValueDraft.value, '')
  assert.equal(page.ruleBatchFailure.value.created, 499)
  assert.equal(page.ruleBatchFailure.value.failed[0].message, 'Invalid CIDR')
  assert.equal(page.ruleBatchFailure.value.failed[1].message, 'connection closed')
  assert.equal(page.rules.value[0].id, 'custom-1')

  page.ruleForm.value = '203.0.113.0/24\n198.51.100.0/24'
  await page.saveRule()
  assert.deepEqual(submitted[2], ['203.0.113.0/24', '198.51.100.0/24'])
  assert.equal(page.ruleEditorOpen.value, false)
  assert.equal(page.ruleBatchFailure.value, null)
})

for (const firstMode of ['ip', 'domain']) {
  test(`changing lookup from ${firstMode} discards its response and keeps the later result`, async () => {
    const pending = []
    const page = createPage({
      get: (url, { params, signal }) => new Promise(resolve => pending.push({ params, signal, resolve })),
    })
    const nextMode = firstMode === 'ip' ? 'domain' : 'ip'
    page.lookupForm.mode = firstMode
    page.lookupForm.target = firstMode === 'ip' ? '192.0.2.1' : 'old.example'
    const first = page.runLookup()
    page.lookupForm.mode = nextMode
    page.lookupForm.target = nextMode === 'ip' ? '192.0.2.2' : 'new.example'
    const second = page.runLookup()
    const result = { provider: 'current' }
    pending[0].resolve(response({ provider: 'obsolete', cdn: { provider: 'obsolete' } }))
    await first
    assert.equal(pending[0].signal.aborted, true)
    assert.equal(page.lookupResult.value, null)
    assert.equal(page.actionKey.value, 'lookup')

    const target = nextMode === 'ip' ? pending[1].params.ip : pending[1].params.domain
    assert.equal(target, page.lookupForm.target)
    pending[1].resolve(response(nextMode === 'ip' ? result : { cdn: result, cdn_fronting: 'partial' }))
    await second
    assert.deepEqual(page.lookupResult.value, result)
    assert.equal(page.lookupFronting.value, nextMode === 'domain' ? 'partial' : '')
    assert.equal(page.actionKey.value, '')
  })
}

test('rule search includes the eleventh and final values of a dataset rule', () => {
  const page = createPage({})
  page.rules.value = [
    { id: 'dataset', values: [...Array.from({ length: 10 }, (_, i) => `192.0.2.${i}/32`), '198.51.100.0/24', '2001:DB8::/32'] },
    { id: 'other', values: ['192.0.2.0/24'] },
  ]
  for (const query of ['198.51.100.0/24', '2001:db8::']) {
    page.ruleQuery.value = query
    assert.equal(page.filteredRules.value.length, 1)
    assert.equal(page.filteredRules.value[0].id, 'dataset')
  }
})
