import { getCurrentInstance, onBeforeUnmount, onMounted, ref } from 'vue'

const globalCapsLockOn = ref(false)
let handledCapsLockKeydown = false
let lastHandledEvent = null
let activeListeners = 0

export function syncGlobalCapsLock(event) {
  if (!event || event === lastHandledEvent) return
  if (typeof event.getModifierState !== 'function') return
  if (event.type === 'keydown' && event.repeat) return
  lastHandledEvent = event

  const state = event.getModifierState('CapsLock')
  if (event.key === 'CapsLock') {
    if (event.type === 'keydown') {
      handledCapsLockKeydown = true
      globalCapsLockOn.value = !globalCapsLockOn.value
      return
    }
    if (event.type === 'keyup') {
      if (!handledCapsLockKeydown || state === false) {
        globalCapsLockOn.value = state
      }
      handledCapsLockKeydown = false
      return
    }
  }

  handledCapsLockKeydown = false
  globalCapsLockOn.value = state
}

export function resetGlobalCapsLockForTest() {
  globalCapsLockOn.value = false
  handledCapsLockKeydown = false
  lastHandledEvent = null
}

function attachGlobalListeners() {
  if (typeof window === 'undefined') return
  if (activeListeners === 0) {
    window.addEventListener('keydown', syncGlobalCapsLock, true)
    window.addEventListener('keyup', syncGlobalCapsLock, true)
    window.addEventListener('mousedown', syncGlobalCapsLock, true)
  }
  activeListeners += 1
}

function detachGlobalListeners() {
  if (typeof window === 'undefined' || activeListeners === 0) return
  activeListeners -= 1
  if (activeListeners === 0) {
    window.removeEventListener('keydown', syncGlobalCapsLock, true)
    window.removeEventListener('keyup', syncGlobalCapsLock, true)
    window.removeEventListener('mousedown', syncGlobalCapsLock, true)
  }
}

export function useCapsLock() {
  const focusedField = ref('')

  if (getCurrentInstance()) {
    onMounted(attachGlobalListeners)
    onBeforeUnmount(detachGlobalListeners)
  }

  function focusField(field = 'default') {
    focusedField.value = field
  }

  function updateCapsLock(event, field = 'default') {
    if (field) focusedField.value = field
    syncGlobalCapsLock(event)
  }

  function clearCapsLock(field = 'default') {
    if (!field || focusedField.value === field) {
      focusedField.value = ''
    }
  }

  function isCapsLockActive(field = 'default') {
    return globalCapsLockOn.value && focusedField.value === field
  }

  return {
    capsLockOn: globalCapsLockOn,
    focusedField,
    focusField,
    updateCapsLock,
    clearCapsLock,
    isCapsLockActive,
  }
}
