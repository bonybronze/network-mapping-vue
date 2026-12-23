import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

test('initial deep-link navigation completes before mounting account-based redirects', async () => {
  const source = readFileSync(new URL('./main.js', import.meta.url), 'utf8')
  let ready, mounts = 0, syncs = 0
  const initialNavigation = new Promise(resolve => { ready = resolve })
  const app = { use: () => app, component: () => app, mount: () => { mounts++ } }
  const context = vm.createContext({
    document: { querySelector: () => ({}) },
    window: { location: { replace: () => assert.fail('unexpected login redirect') } },
    loadBrowserSession: async () => true, loadSystemPreferences: async () => {},
    syncSystemPreferences: () => { syncs++ }, initWebAnalytics: () => {}, createApp: () => app,
    router: { isReady: () => initialNavigation }, i18n: {}, App: {},
    SystemDateTimeInput: {}, LanguageSelect: {}, StartupFailure: {},
  })
  vm.runInContext(source.slice(source.indexOf('async function start()'), source.lastIndexOf('\nstart()')), context)
  const pending = context.start()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(mounts, 0)
  assert.equal(syncs, 0)
  ready()
  await pending
  assert.equal(mounts, 1)
  assert.equal(syncs, 1)
})
