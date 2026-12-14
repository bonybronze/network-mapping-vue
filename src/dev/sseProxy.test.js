import assert from 'node:assert/strict'
import { once } from 'node:events'
import http from 'node:http'
import http2 from 'node:http2'
import test from 'node:test'
import { createServer } from 'vite'
import { configureSseProxy } from './sseProxy.js'

async function listen(server) {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  return `http://127.0.0.1:${server.address().port}`
}

test('HTTP/2 cancellations through Vite release SSE upstreams without closing sibling streams', { timeout: 10000 }, async t => {
  const active = new Map()
  const upstream = http.createServer((req, res) => {
    active.set(req.url, once(res, 'close', { signal: AbortSignal.timeout(5000) }))
    res.once('close', () => active.delete(req.url))
    res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8' })
    res.write('event: ready\ndata: {}\n\n')
  })
  t.after(() => { upstream.closeAllConnections(); upstream.close() })
  const target = await listen(upstream)
  const vite = await createServer({
    configFile: false, logLevel: 'silent', optimizeDeps: { noDiscovery: true },
    server: { middlewareMode: true, hmr: false, watch: null,
      proxy: { '/api': { target, configure: configureSseProxy } } },
  })
  const downstream = http2.createServer(vite.middlewares)
  const client = http2.connect(await listen(downstream))
  t.after(async () => { client.destroy(); downstream.close(); await vite.close() })
  const open = async id => {
    const stream = client.request({ ':path': `/api/${id}/events`, accept: 'text/event-stream' })
    stream.end()
    await once(stream, 'data')
    return stream
  }
  const persistent = await open('access')
  for (let round = 0; round < 3; round++) {
    const streams = await Promise.all(Array.from({ length: 19 }, (_, i) => open(i)))
    assert.equal(active.size, 20)
    for (const stream of streams) stream.close(http2.constants.NGHTTP2_CANCEL)
    await Promise.all(streams.map((_, i) => active.get(`/api/${i}/events`)))
    assert.deepEqual([...active.keys()], ['/api/access/events'])
  }
  persistent.close(http2.constants.NGHTTP2_CANCEL)
  await active.get('/api/access/events')
  assert.equal(active.size, 0)
})
