import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { compileScript, parse } from 'vue/compiler-sfc'

test('CdnSettings compiles and exposes all management tabs and API endpoints', () => {
  const source = readFileSync(new URL('./CdnSettings.vue', import.meta.url), 'utf8')
  const { descriptor } = parse(source)
  const compiled = compileScript(descriptor, { id: 'cdn-settings-test' })
  assert.ok(compiled.content.includes('/api/cdn/datasets'))
  assert.ok(compiled.content.includes('/api/cdn/rules'))
  assert.ok(compiled.content.includes('/api/cdn/settings'))
  assert.ok(compiled.content.includes('/api/cdn/coverage'))
  assert.ok(compiled.content.includes('/api/cdn/lookup'))
})
