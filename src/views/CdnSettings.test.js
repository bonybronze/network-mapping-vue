import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { compileScript, parse } from 'vue/compiler-sfc'

test('CdnSettings compiles, exposes management tabs and API endpoints, and uses daisyUI v5 layout', () => {
  const source = readFileSync(new URL('./CdnSettings.vue', import.meta.url), 'utf8')
  const { descriptor } = parse(source)
  const compiled = compileScript(descriptor, { id: 'cdn-settings-test' })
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
