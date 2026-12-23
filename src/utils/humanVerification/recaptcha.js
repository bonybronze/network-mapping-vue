const SCRIPT_URL = 'https://www.google.com/recaptcha/api.js?render=explicit'

export function createRecaptchaLoader(windowObject, documentObject, timeoutMs = 10000) {
  let pending = null
  const ready = () => ['render', 'reset'].every((name) => typeof windowObject.grecaptcha?.[name] === 'function')
  return function load() {
    if (ready()) return Promise.resolve(windowObject.grecaptcha)
    if (pending) return pending
    pending = new Promise((resolve, reject) => {
      const script = documentObject.createElement('script')
      let timer
      let settled = false
      const cleanup = () => {
        clearTimeout(timer)
        script.onload = null
        script.onerror = null
      }
      const finish = (sdk) => {
        if (settled) return
        settled = true
        cleanup()
        resolve(sdk)
      }
      const fail = () => {
        if (settled) return
        settled = true
        cleanup()
        script.remove()
        pending = null
        reject(new Error('验证组件加载失败，请检查网络后重试。'))
      }
      script.src = SCRIPT_URL
      script.async = true
      script.defer = true
      script.onload = () => {
        if (ready()) return finish(windowObject.grecaptcha)
        if (typeof windowObject.grecaptcha?.ready === 'function') {
          windowObject.grecaptcha.ready(() => {
            if (ready()) finish(windowObject.grecaptcha)
            else fail()
          })
          return
        }
        fail()
      }
      script.onerror = fail
      timer = setTimeout(fail, timeoutMs)
      documentObject.head.appendChild(script)
    })
    return pending
  }
}

let loadScript
function loadRecaptcha() {
  loadScript ||= createRecaptchaLoader(window, document)
  return loadScript()
}

export async function createRecaptchaWidget(container, options, events, isActive, load = loadRecaptcha) {
  const sdk = await load()
  if (!isActive()) return null
  let removed = false
  let widgetId
  const active = () => !removed && isActive()
  const invalidate = (reason) => {
    if (!active()) return
    events.invalidated(reason)
    if (widgetId !== undefined) sdk.reset(widgetId)
  }
  const host = container?.ownerDocument?.createElement ? container.ownerDocument.createElement('div') : container
  if (host !== container && container?.appendChild) {
    container.innerHTML = ''
    container.appendChild(host)
  }
  const theme = options.theme === 'dark' ? 'dark' : 'light'
  const hl = options.language === 'zh-cn' ? 'zh-CN' : options.language
  widgetId = sdk.render(host, {
    sitekey: options.siteKey,
    theme,
    size: options.size || 'normal',
    ...(hl ? { hl } : {}),
    callback: (token) => { if (active()) events.token(token) },
    'expired-callback': () => invalidate('expired'),
    'error-callback': () => { if (active()) events.error('验证失败，请重新验证。') },
  })
  return {
    reset() {
      if (active()) {
        events.invalidated('reset')
        sdk.reset(widgetId)
      }
    },
    remove() {
      if (removed) return
      removed = true
      if (container && 'innerHTML' in container) container.innerHTML = ''
    },
  }
}
