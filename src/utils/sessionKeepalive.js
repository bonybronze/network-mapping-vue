export const DEFAULT_KEEPALIVE_INCREMENT_MINUTES = 10
export const DEFAULT_KEEPALIVE_WINDOW_SECONDS = 120
export const MAX_KEEPALIVE_MINUTES = 360
export const MAX_TIMER_CHUNK_MS = 60_000
export const RETRY_DELAY_MS = 15_000

export function parseSessionKeepaliveState(payload, localNowMs = Date.now()) {
  if (!payload || typeof payload !== 'object') return null
  const expiresAtMs = Number(payload.expires_at_ms)
  if (!Number.isFinite(expiresAtMs) || expiresAtMs <= 0) return null
  const serverTimeRaw = Number(payload.server_time_ms)
  const serverTimeMs = Number.isFinite(serverTimeRaw) && serverTimeRaw > 0 ? serverTimeRaw : localNowMs
  const maxRaw = Number(payload.keepalive_max_minutes)
  const extRaw = Number(payload.keepalive_extended_minutes)
  const incRaw = Number(payload.keepalive_increment_minutes)
  const winRaw = Number(payload.keepalive_window_seconds)

  const keepaliveIncrementMinutes = Number.isFinite(incRaw) && incRaw > 0
    ? Math.floor(incRaw)
    : DEFAULT_KEEPALIVE_INCREMENT_MINUTES
  const keepaliveMaxMinutes = Number.isFinite(maxRaw) && maxRaw >= 0
    ? Math.min(MAX_KEEPALIVE_MINUTES, Math.floor(maxRaw))
    : 0
  const keepaliveExtendedMinutes = Number.isFinite(extRaw) && extRaw >= 0
    ? Math.floor(extRaw)
    : 0
  const keepaliveWindowSeconds = Number.isFinite(winRaw) && winRaw > 0
    ? Math.floor(winRaw)
    : DEFAULT_KEEPALIVE_WINDOW_SECONDS

  return {
    expiresAtMs,
    clockOffsetMs: serverTimeMs - localNowMs,
    keepaliveMaxMinutes,
    keepaliveExtendedMinutes,
    keepaliveIncrementMinutes,
    keepaliveWindowSeconds,
  }
}

export function canExtendSession(state) {
  if (!state) return false
  return state.keepaliveMaxMinutes >= state.keepaliveIncrementMinutes
    && state.keepaliveExtendedMinutes + state.keepaliveIncrementMinutes <= state.keepaliveMaxMinutes
}

export function remainingSessionMs(state, localNowMs = Date.now()) {
  if (!state) return 0
  return state.expiresAtMs - (localNowMs + state.clockOffsetMs)
}

export function shouldSendKeepaliveNow(state, isTabVisible, localNowMs = Date.now()) {
  if (!isTabVisible || !canExtendSession(state)) return false
  const remaining = remainingSessionMs(state, localNowMs)
  return remaining > 0 && remaining <= state.keepaliveWindowSeconds * 1000
}

export function nextKeepaliveDelayMs(state, localNowMs = Date.now()) {
  if (!canExtendSession(state)) return null
  const remaining = remainingSessionMs(state, localNowMs)
  if (remaining <= 0) return null
  const windowMs = state.keepaliveWindowSeconds * 1000
  if (remaining <= windowMs) return 0
  const leadMs = Math.min(
    Math.max(15_000, Math.floor(windowMs * 0.75)),
    Math.max(15_000, windowMs - 10_000),
  )
  return Math.max(1000, remaining - leadMs)
}
