import http from '@/utils/http'
import {
  MAX_TIMER_CHUNK_MS,
  RETRY_DELAY_MS,
  nextKeepaliveDelayMs,
  parseSessionKeepaliveState,
  shouldSendKeepaliveNow,
} from '@/utils/sessionKeepalive'

const CHANNEL_NAME = 'nm-session-keepalive'

export function createSessionKeepaliveController() {
  let state = null
  let timer = null
  let inFlight = false
  let active = false
  let channel = null

  function clearTimer() {
    if (timer !== null) {
      window.clearTimeout(timer)
      timer = null
    }
  }

  function isVisible() {
    return typeof document !== 'undefined' && document.visibilityState === 'visible'
  }

  function schedule(delayOverride = null) {
    clearTimer()
    if (!active || !state) return
    const delay = delayOverride ?? nextKeepaliveDelayMs(state)
    if (delay === null) return
    const waitMs = Math.min(delay, MAX_TIMER_CHUNK_MS)
    timer = window.setTimeout(onTick, waitMs)
  }

  function applyPayload(payload, { broadcast = false } = {}) {
    const parsed = parseSessionKeepaliveState(payload)
    if (!parsed) {
      state = null
      clearTimer()
      return
    }
    state = parsed
    if (broadcast && channel) {
      try {
        channel.postMessage({ type: 'state', payload })
      } catch {
        // Ignore BroadcastChannel errors on unsupported/closing contexts.
      }
    }
    schedule()
  }

  async function sendKeepalive() {
    if (!active || inFlight || !shouldSendKeepaliveNow(state, isVisible())) {
      schedule()
      return
    }
    inFlight = true
    clearTimer()
    try {
      const response = await http.post('/api/auth/session/keepalive', null, {
        timeout: 10000,
      })
      if (!active) return
      if (response.status === 200 && response.data?.success) {
        applyPayload(response.data, { broadcast: true })
      } else {
        schedule(RETRY_DELAY_MS)
      }
    } catch (error) {
      if (!active) return
      if (error?.response?.status === 401) {
        stop()
        return
      }
      schedule(RETRY_DELAY_MS)
    } finally {
      inFlight = false
    }
  }

  function onTick() {
    timer = null
    if (!active || !state) return
    if (shouldSendKeepaliveNow(state, isVisible())) {
      void sendKeepalive()
      return
    }
    schedule()
  }

  function onVisibilityOrFocus() {
    if (!active || !state || !isVisible()) return
    if (shouldSendKeepaliveNow(state, true)) {
      void sendKeepalive()
    } else {
      schedule()
    }
  }

  function onPolicyUpdated() {
    if (!active) return
    void refresh({ broadcast: true })
  }

  function onSessionExpired() {
    stop()
  }

  async function refresh({ broadcast = false } = {}) {
    if (!active) return
    try {
      const response = await http.get('/api/auth/session', {
        timeout: 10000,
      })
      if (!active) return
      if (response.status === 200 && response.data?.success && !response.data?.totp_pending) {
        applyPayload(response.data, { broadcast })
      }
    } catch (error) {
      if (error?.response?.status === 401) stop()
    }
  }

  function start() {
    if (active) {
      void refresh()
      return
    }
    active = true
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        channel = new BroadcastChannel(CHANNEL_NAME)
        channel.onmessage = (event) => {
          if (!active || !event?.data) return
          if (event.data.type === 'state' && event.data.payload) {
            applyPayload(event.data.payload)
          }
        }
      } catch {
        channel = null
      }
    }
    document.addEventListener('visibilitychange', onVisibilityOrFocus)
    window.addEventListener('focus', onVisibilityOrFocus)
    window.addEventListener('session-policy-updated', onPolicyUpdated)
    window.addEventListener('session-expired', onSessionExpired)
    void refresh()
  }

  function stop() {
    active = false
    state = null
    inFlight = false
    clearTimer()
    document.removeEventListener('visibilitychange', onVisibilityOrFocus)
    window.removeEventListener('focus', onVisibilityOrFocus)
    window.removeEventListener('session-policy-updated', onPolicyUpdated)
    window.removeEventListener('session-expired', onSessionExpired)
    if (channel) {
      try {
        channel.close()
      } catch {
        // Ignore close errors.
      }
      channel = null
    }
  }

  return { start, stop, refresh }
}
