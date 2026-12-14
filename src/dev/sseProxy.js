// HTTP/2 CANCEL can mark the downstream response writableFinished even though
// the HTTP/1 upstream is still streaming. Close only this request's response.
export function configureSseProxy(proxy) {
  proxy.on('proxyRes', (upstream, _request, downstream) => {
    if (upstream.headers['content-type']?.split(';')[0].trim() !== 'text/event-stream') return
    const disconnect = () => {
      if (!upstream.complete) upstream.destroy()
    }
    if (downstream.destroyed || downstream.closed) disconnect()
    else downstream.once('close', disconnect)
  })
}
