import assert from 'node:assert/strict'
import test from 'node:test'
import { previewScriptTag, settingsForm, settingsPayload, validateSettings } from './webAnalyticsSettings.js'

function baseResponse(overrides = {}) {
  return {
    revision: 1,
    document: {
      provider: 'none',
      track_login_page: false,
      umami: {
        script_url: '',
        website_id: '',
        host_url: '',
        domains: '',
        auto_track: true,
        exclude_search: true,
        do_not_track: false,
      },
      rybbit: {
        script_url: '',
        site_id: '',
        track_spa: true,
        session_replay: false,
      },
      custom: {
        script_url: '',
        load_mode: 'defer',
        attributes: [],
        connect_origins: [],
      },
      ...overrides,
    },
  }
}

test('parses and validates Umami preset settings', () => {
  const form = settingsForm(baseResponse())
  form.provider = 'umami'
  assert.ok(validateSettings(form))

  form.umami.script_url = 'https://umami.example.com/script.js'
  form.umami.website_id = 'web-123'
  assert.equal(validateSettings(form), '')

  const payload = settingsPayload(form)
  assert.equal(payload.expected_revision, 1)
  assert.equal(payload.document.provider, 'umami')
  assert.equal(payload.document.umami.website_id, 'web-123')
  assert.equal(
    previewScriptTag(form),
    '<script src="https://umami.example.com/script.js" defer data-website-id="web-123" data-exclude-search="true"></script>',
  )
})

test('validates Rybbit preset and generates data-site-id preview', () => {
  const form = settingsForm(baseResponse())
  form.provider = 'rybbit'
  form.rybbit.script_url = '/_analytics/rybbit.js'
  form.rybbit.site_id = 'site-9'
  assert.equal(validateSettings(form), '')
  assert.equal(
    previewScriptTag(form),
    '<script src="/_analytics/rybbit.js" defer data-site-id="site-9"></script>',
  )
})

test('validates custom provider attributes and connect origins', () => {
  const form = settingsForm(baseResponse())
  form.provider = 'custom'
  form.custom.script_url = 'https://plausible.io/js/script.js'
  form.custom.load_mode = 'async'
  form.custom.attributes = [{ name: 'onload', value: 'alert(1)' }]
  assert.ok(validateSettings(form))

  form.custom.attributes = [{ name: 'data-domain', value: 'console.example.com' }]
  form.custom.connect_origins_text = 'https://ingest.plausible.io\nhttp://bad.example.com'
  assert.ok(validateSettings(form))

  form.custom.connect_origins_text = 'https://ingest.plausible.io'
  assert.equal(validateSettings(form), '')
  const payload = settingsPayload(form)
  assert.deepEqual(payload.document.custom.connect_origins, ['https://ingest.plausible.io'])
  assert.equal(
    previewScriptTag(form),
    '<script src="https://plausible.io/js/script.js" async data-domain="console.example.com"></script>',
  )
})
