import assert from 'node:assert/strict'
import test from 'node:test'
import { resetGlobalCapsLockForTest, syncGlobalCapsLock, useCapsLock } from './useCapsLock.js'

function keyEvent(type, key, capsLock) {
  return {
    type,
    key,
    repeat: false,
    getModifierState: (mod) => (mod === 'CapsLock' ? capsLock : false),
  }
}

test('handles X11/Firefox pre-toggle keydown and post-toggle keyup', () => {
  resetGlobalCapsLockForTest()
  const { capsLockOn } = useCapsLock()

  // Turn ON: keydown=false (old), keyup=true (new)
  syncGlobalCapsLock(keyEvent('keydown', 'CapsLock', false))
  syncGlobalCapsLock(keyEvent('keyup', 'CapsLock', true))
  assert.equal(capsLockOn.value, true)

  // Turn OFF: keydown=true (old), keyup=false (new)
  syncGlobalCapsLock(keyEvent('keydown', 'CapsLock', true))
  syncGlobalCapsLock(keyEvent('keyup', 'CapsLock', false))
  assert.equal(capsLockOn.value, false)
})

test('handles Linux Chromium where both keydown and keyup stay true when turning CapsLock off', () => {
  resetGlobalCapsLockForTest()
  const { capsLockOn } = useCapsLock()

  // Turn ON: keydown=true, keyup=true
  syncGlobalCapsLock(keyEvent('keydown', 'CapsLock', true))
  syncGlobalCapsLock(keyEvent('keyup', 'CapsLock', true))
  assert.equal(capsLockOn.value, true)

  // Turn OFF: both keydown and keyup erroneously report true on Linux Chromium
  const down = keyEvent('keydown', 'CapsLock', true)
  syncGlobalCapsLock(down)
  syncGlobalCapsLock(down)
  const up = keyEvent('keyup', 'CapsLock', true)
  syncGlobalCapsLock(up)
  syncGlobalCapsLock(up)
  assert.equal(capsLockOn.value, false)
})

test('handles macOS keydown-only ON and keyup-only OFF without intermediate keys', () => {
  resetGlobalCapsLockForTest()
  const { capsLockOn } = useCapsLock()

  syncGlobalCapsLock(keyEvent('keydown', 'CapsLock', true))
  assert.equal(capsLockOn.value, true)

  syncGlobalCapsLock(keyEvent('keyup', 'CapsLock', false))
  assert.equal(capsLockOn.value, false)
})

test('non-CapsLock key or mouse events resync authoritative hardware state', () => {
  resetGlobalCapsLockForTest()
  const { capsLockOn } = useCapsLock()

  syncGlobalCapsLock(keyEvent('mousedown', undefined, true))
  assert.equal(capsLockOn.value, true)

  syncGlobalCapsLock(keyEvent('keydown', 'a', false))
  assert.equal(capsLockOn.value, false)
})
