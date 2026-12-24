const SCRIPT_URL = 'https://static.geetest.com/v4/gt4.js'

export function createGeetestLoader(windowObject, documentObject, timeoutMs = 10000) {
  let pending = null
  const ready = () => typeof windowObject.initGeetest4 === 'function'
  return function load() {
    if (ready()) return Promise.resolve(windowObject.initGeetest4)
    if (pending) return pending
    pending = new Promise((resolve, reject) => {
      const script = documentObject.createElement('script')
      let timer
      const cleanup = () => {
        clearTimeout(timer)
        script.onload = null
        script.onerror = null
      }
      const fail = () => {
        cleanup()
        script.remove()
        pending = null
        reject(new Error('验证组件加载失败，请检查网络后重试。'))
      }
      script.src = SCRIPT_URL
      script.async = true
      script.onload = () => {
        if (!ready()) return fail()
        cleanup()
        resolve(windowObject.initGeetest4)
      }
      script.onerror = fail
      timer = setTimeout(fail, timeoutMs)
      documentObject.head.appendChild(script)
    })
    return pending
  }
}

let loadScript
function loadGeetest() {
  loadScript ||= createGeetestLoader(window, document)
  return loadScript()
}

export async function createGeetestWidget(container, options, events, isActive, load = loadGeetest) {
  const initGeetest4 = await load()
  if (!isActive()) return null
  let removed = false
  let captchaObj = null
  const active = () => !removed && isActive()
  const language = options.language === 'zh-cn' ? 'zho' : 'eng'

  await new Promise((resolve, reject) => {
    try {
      initGeetest4({
        captchaId: options.siteKey,
        product: 'float',
        language,
      }, (instance) => {
        if (!active()) {
          instance?.destroy?.()
          resolve()
          return
        }
        captchaObj = instance
        if (typeof instance.appendTo === 'function') {
          instance.appendTo(container)
        }
        instance.onSuccess?.(() => {
          if (!active()) return
          const result = instance.getValidate?.()
          if (
            result
            && typeof result.lot_number === 'string' && result.lot_number.trim()
            && typeof result.captcha_output === 'string' && result.captcha_output.trim()
            && typeof result.pass_token === 'string' && result.pass_token.trim()
            && typeof result.gen_time === 'string' && result.gen_time.trim()
          ) {
            events.token({
              lot_number: result.lot_number,
              captcha_output: result.captcha_output,
              pass_token: result.pass_token,
              gen_time: result.gen_time,
            })
          } else {
            events.error('验证失败，请重新验证。')
          }
        })
        instance.onError?.(() => {
          if (active()) events.error('验证失败，请重新验证。')
        })
        instance.onClose?.(() => {
          if (active()) events.invalidated('closed')
        })
        resolve()
      })
    } catch {
      reject(new Error('验证组件初始化失败，请重试。'))
    }
  })

  if (!active()) return null

  return {
    reset() {
      if (active()) {
        events.invalidated('reset')
        captchaObj?.reset?.()
      }
    },
    remove() {
      if (removed) return
      removed = true
      captchaObj?.destroy?.()
      captchaObj = null
    },
  }
}
