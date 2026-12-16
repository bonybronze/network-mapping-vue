import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import { computed, ref } from 'vue'
import { compileScript, parse } from 'vue/compiler-sfc'

const { descriptor } = parse(readFileSync(new URL('./DataExportSettings.vue', import.meta.url), 'utf8'))
const compiled = compileScript(descriptor, { id: 'export-settings-test' })
const source = compiled.scriptSetupAst.filter(node => node.type === 'ImportDeclaration')
  .reverse().reduce((code, node) => code.slice(0, node.start) + code.slice(node.end), descriptor.scriptSetup.content)
const document = { local: true, s3: false, batch_size: 2000, workers: 1, upload_concurrency: 2 }
const limits = { batch_size: 100000, workers: 64, upload_concurrency: 128 }

function createPage(put = async (_, body) => ({ data: { data: { document: body.document, revision: 2, s3_configured: true, limits } } })) {
  return vm.runInNewContext(`${source}\n;({ apply, save, form, dirty, valid, validationErrors, alert, loading, conflict, saving, limits })`, {
    computed, ref, useId: () => 'test', AbortController, http: { put },
    tr: (text, values = []) => text.replace(/\{(\d+)\}/g, (_, i) => values[i]),
    useUnsavedChanges() {}, onMounted() {}, onBeforeUnmount() {},
  })
}
function loaded(put) {
  const page = createPage(put)
  page.apply({ document, revision: 1, s3_configured: true, limits })
  page.loading.value = false
  return page
}

test('all performance fields accept the advertised maximum and explain invalid values', () => {
  const page = loaded()
  for (const [key, max] of Object.entries(limits)) {
    for (const value of [1, 10, max]) {
      page.form.value[key] = value
      assert.equal(page.valid.value, true, `${key}: ${value}`)
    }
    for (const value of [0, max + 1, 1.5, '', 'abc']) {
      page.form.value[key] = value
      assert.equal(page.valid.value, false)
      assert.match(page.validationErrors.value[key], new RegExp(`1–${max}`))
    }
    page.form.value[key] = document[key]
  }
})

test('invalid changes explain why saving failed without sending a request or losing edits', async () => {
  let requests = 0
  const page = loaded(async () => { requests++ })
  page.form.value.workers = 65
  assert.equal(await page.save(), false)
  assert.equal(requests, 0)
  assert.match(page.alert.value.description, /1–64/)
  assert.equal(page.dirty.value, true)
  page.form.value.workers = 10
  assert.equal(page.valid.value, true)
})

test('higher settings are sent as numbers and a successful save clears dirty state', async () => {
  const page = loaded(async (_, body) => {
    assert.equal(body.expected_revision, 1)
    assert.equal(body.document.batch_size, 100000)
    assert.equal(body.document.workers, 64)
    assert.equal(body.document.upload_concurrency, 128)
    return { data: { data: { document: body.document, revision: 2, s3_configured: true, limits } } }
  })
  Object.assign(page.form.value, limits)
  assert.equal(await page.save(), true)
  assert.equal(page.dirty.value, false)
})

test('older servers retain their smaller limits', () => {
  const page = createPage()
  page.apply({ document, revision: 1, s3_configured: false })
  page.form.value.workers = 10
  assert.equal(page.valid.value, false)
  assert.match(page.validationErrors.value.workers, /1–4/)
})

test('save errors retain edits and conflicts require a reload', async () => {
  for (const status of [503, 409]) {
    const page = loaded(async () => { throw { response: { status } } })
    page.form.value.workers = 10
    assert.equal(await page.save(), false)
    assert.equal(page.form.value.workers, 10)
    assert.equal(page.dirty.value, true)
    assert.equal(page.saving.value, false)
    assert.equal(page.conflict.value, status === 409)
  }
})
