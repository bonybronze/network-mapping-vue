import test from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'
import vue from '@vitejs/plugin-vue'
import { createSSRApp } from 'vue'
import { renderToString } from 'vue/server-renderer'

test('AssetTags renders active and expired tags distinctly without removing expired tags', async () => {
  const server = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('../../', import.meta.url)),
    plugins: [vue()],
    server: { middlewareMode: true, hmr: false },
    logLevel: 'silent',
  })
  try {
    const { i18n } = await server.ssrLoadModule('/src/i18n/index.js')
    i18n.global.locale.value = 'zh-CN'
    const { default: component } = await server.ssrLoadModule('/src/components/AssetTags.vue')
    const render = (tags) => renderToString(createSSRApp(component, { tags }))

    const activeHtml = await render([
      {
        id: 1,
        name: '恶意IOC',
        kind: 'malicious',
        description: '由威胁情报恶意 IOC 自动标记',
        assigned_at: '2026-12-01T00:00:00Z',
        expires_at: '2099-06-01T00:00:00Z',
        source: 'intel_ioc',
      },
    ])
    assert.match(activeHtml, /恶意IOC/)
    assert.match(activeHtml, /badge-error/)
    assert.doesNotMatch(activeHtml, /已过期/)
    assert.doesNotMatch(activeHtml, /badge-outline/)

    const expiredHtml = await render([
      {
        id: 1,
        name: '恶意IOC',
        kind: 'malicious',
        description: '由威胁情报恶意 IOC 自动标记',
        assigned_at: '2025-01-01T00:00:00Z',
        expires_at: '2025-07-01T00:00:00Z',
        source: 'intel_ioc',
      },
    ])
    assert.match(expiredHtml, /恶意IOC/)
    assert.match(expiredHtml, /已过期/)
    assert.match(expiredHtml, /badge-error/)
    assert.match(expiredHtml, /badge-outline/)
  } finally {
    await server.close()
  }
})
