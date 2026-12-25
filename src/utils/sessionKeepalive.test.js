import test from 'node:test'
import assert from 'node:assert/strict'
import {
  canExtendSession,
  nextKeepaliveDelayMs,
  parseSessionKeepaliveState,
  shouldSendKeepaliveNow,
} from './sessionKeepalive.js'

test('parseSessionKeepaliveState normalizes fields and computes clock offset', () => {
  const localNow = 1_700_000_000_000
  const state = parseSessionKeepaliveState({
    server_time_ms: localNow + 5_000,
    expires_at_ms: localNow + 5_000 + 45 * 60 * 1000,
    keepalive_max_minutes: 60,
    keepalive_extended_minutes: 10,
    keepalive_increment_minutes: 10,
    keepalive_window_seconds: 120,
  }, localNow)

  assert.equal(state.clockOffsetMs, 5_000)
  assert.equal(state.keepaliveMaxMinutes, 60)
  assert.equal(state.keepaliveExtendedMinutes, 10)
  assert.equal(canExtendSession(state), true)
})

test('disabled or exhausted keepalive never schedules or sends requests', () => {
  const now = 1_700_000_000_000
  const disabled = parseSessionKeepaliveState({
    server_time_ms: now,
    expires_at_ms: now + 60_000,
    keepalive_max_minutes: 0,
    keepalive_extended_minutes: 0,
  }, now)
  assert.equal(canExtendSession(disabled), false)
  assert.equal(nextKeepaliveDelayMs(disabled, now), null)
  assert.equal(shouldSendKeepaliveNow(disabled, true, now), false)

  const exhausted = parseSessionKeepaliveState({
    server_time_ms: now,
    expires_at_ms: now + 60_000,
    keepalive_max_minutes: 360,
    keepalive_extended_minutes: 360,
  }, now)
  assert.equal(canExtendSession(exhausted), false)
  assert.equal(nextKeepaliveDelayMs(exhausted, now), null)
  assert.equal(shouldSendKeepaliveNow(exhausted, true, now), false)
})

test('keepalive waits until near expiry and only fires when tab is visible', () => {
  const now = 1_700_000_000_000
  const state = parseSessionKeepaliveState({
    server_time_ms: now,
    expires_at_ms: now + 10 * 60 * 1000,
    keepalive_max_minutes: 60,
    keepalive_extended_minutes: 0,
    keepalive_window_seconds: 120,
  }, now)

  // 10 minutes left: not due yet; scheduled for 90s before expiry (8m30s from now)
  assert.equal(shouldSendKeepaliveNow(state, true, now), false)
  assert.equal(nextKeepaliveDelayMs(state, now), 10 * 60 * 1000 - 90_000)

  // 100 seconds left: inside 120s window
  const nearExpiry = now + 10 * 60 * 1000 - 100_000
  assert.equal(nextKeepaliveDelayMs(state, nearExpiry), 0)
  assert.equal(shouldSendKeepaliveNow(state, false, nearExpiry), false)
  assert.equal(shouldSendKeepaliveNow(state, true, nearExpiry), true)

  // Past expiry: never fires
  const expired = now + 10 * 60 * 1000 + 1000
  assert.equal(nextKeepaliveDelayMs(state, expired), null)
  assert.equal(shouldSendKeepaliveNow(state, true, expired), false)
})
