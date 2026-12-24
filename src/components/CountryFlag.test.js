import test from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'
import vue from '@vitejs/plugin-vue'
import { createSSRApp } from 'vue'
import { renderToString } from 'vue/server-renderer'

test('CountryFlag renders 4:3 flag-icons span for valid codes and renders nothing for missing/unknown codes', async () => {
  const server = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('../../', import.meta.url)),
    plugins: [vue()],
    server: { middlewareMode: true, hmr: false },
    logLevel: 'silent',
  })
  try {
    const { default: component } = await server.ssrLoadModule('/src/components/CountryFlag.vue')
    const render = (code) => renderToString(createSSRApp(component, { code }))

    const cn = await render('CN')
    assert.match(cn, /class="[^"]*\bfi\b[^"]*\bfi-cn\b[^"]*"/)
    assert.doesNotMatch(cn, /\bfis\b/)

    const us = await render(' us ')
    assert.match(us, /\bfi-us\b/)

    const empty = await render('')
    assert.doesNotMatch(empty, /<span/)

    const unknown = await render('ZZ')
    assert.doesNotMatch(unknown, /<span/)
  } finally {
    await server.close()
  }
})
