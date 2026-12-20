<script setup>
import { computed, nextTick, ref, useId, watch } from 'vue'
import { tr } from '../i18n/index.js'

const props = defineProps({
  modelValue: { type: String, default: '' },
  length: { type: Number, default: 6 },
  id: { type: String, default: '' },
  label: { type: String, default: '' },
  disabled: { type: Boolean, default: false },
  required: { type: Boolean, default: false },
})

const emit = defineEmits(['update:modelValue', 'enter'])

const fallbackId = useId()
const baseId = computed(() => props.id || fallbackId)
const inputs = ref([])
const digits = ref(Array(props.length).fill(''))
let lastEmitted = null

function normalizeDigits(value) {
  return String(value ?? '').replace(/\D/g, '').slice(0, props.length)
}

function syncFromModelValue(value) {
  const normalized = normalizeDigits(value)
  if (normalized === lastEmitted && digits.value.length === props.length) return
  lastEmitted = normalized
  digits.value = Array.from({ length: props.length }, (_, index) => normalized[index] || '')
  void nextTick(() => {
    for (let i = 0; i < props.length; i += 1) {
      if (inputs.value[i]) inputs.value[i].value = digits.value[i]
    }
  })
}

watch(() => [props.modelValue, props.length], ([value]) => {
  syncFromModelValue(value)
}, { immediate: true })

function setInputRef(el, index) {
  inputs.value[index] = el
}

function firstEmptyIndex() {
  return digits.value.findIndex(digit => !digit)
}

function emitValue() {
  const joined = digits.value.join('')
  lastEmitted = joined
  emit('update:modelValue', joined)
}

function focus(clickedIndex) {
  if (props.disabled) return
  const emptyIndex = firstEmptyIndex()
  const targetIndex = emptyIndex !== -1
    ? emptyIndex
    : (typeof clickedIndex === 'number' ? clickedIndex : props.length - 1)
  const target = inputs.value[targetIndex]
  if (!target) return
  target.focus()
  if (emptyIndex === -1 && target.value) target.select()
}

function handlePointerDown(event, index) {
  if (props.disabled || event.pointerType !== 'mouse') return
  const emptyIndex = firstEmptyIndex()
  if (emptyIndex !== -1 && emptyIndex !== index) {
    event.preventDefault()
    focus(index)
  }
}

function applyDigits(raw, startIndex = 0) {
  const clean = normalizeDigits(raw)
  if (!clean) return
  let cursor = startIndex
  for (const ch of clean) {
    if (cursor >= props.length) break
    digits.value[cursor] = ch
    cursor += 1
  }
  emitValue()
  void nextTick(() => {
    for (let i = 0; i < props.length; i += 1) {
      if (inputs.value[i]) inputs.value[i].value = digits.value[i]
    }
    focus()
  })
}

function advanceFocus(index) {
  const emptyIndex = firstEmptyIndex()
  if (emptyIndex !== -1) {
    inputs.value[emptyIndex]?.focus()
  } else if (index < props.length - 1) {
    inputs.value[index + 1]?.focus()
  }
}

function handleInput(event, index) {
  const raw = event.target.value
  const previous = digits.value[index]
  const clean = raw.replace(/\D/g, '')

  if (!clean) {
    digits.value[index] = ''
    event.target.value = ''
    emitValue()
    return
  }

  if (clean === previous && raw !== clean) {
    event.target.value = previous
    return
  }

  if (clean.length === 1) {
    digits.value[index] = clean
    event.target.value = clean
    emitValue()
    advanceFocus(index)
    return
  }

  if (previous && clean.length === 2) {
    const nextDigit = clean[0] === previous ? clean[1] : clean[0]
    digits.value[index] = nextDigit
    event.target.value = nextDigit
    emitValue()
    advanceFocus(index)
    return
  }

  applyDigits(clean, clean.length >= props.length ? 0 : index)
}

function handleKeydown(event, index) {
  if (event.key === 'Enter') {
    emit('enter')
    return
  }
  if (event.key === 'Backspace') {
    event.preventDefault()
    if (digits.value[index]) {
      digits.value[index] = ''
      if (inputs.value[index]) inputs.value[index].value = ''
      emitValue()
      return
    }
    if (index > 0) {
      digits.value[index - 1] = ''
      if (inputs.value[index - 1]) inputs.value[index - 1].value = ''
      emitValue()
      inputs.value[index - 1]?.focus()
    }
    return
  }
  if (event.key === 'Delete') {
    event.preventDefault()
    digits.value[index] = ''
    if (inputs.value[index]) inputs.value[index].value = ''
    emitValue()
    return
  }
  if (event.key === 'ArrowLeft' && index > 0) {
    event.preventDefault()
    inputs.value[index - 1]?.focus()
    return
  }
  if (event.key === 'ArrowRight' && index < props.length - 1) {
    event.preventDefault()
    inputs.value[index + 1]?.focus()
  }
}

function handlePaste(event, index) {
  const pasted = (event.clipboardData?.getData('text') || '').replace(/\D/g, '')
  if (!pasted) return
  event.preventDefault()
  const emptyIndex = firstEmptyIndex()
  const startIndex = pasted.length >= props.length
    ? 0
    : (emptyIndex !== -1 ? emptyIndex : index)
  applyDigits(pasted, startIndex)
}

defineExpose({ focus })
</script>

<template>
  <div class="grid w-full gap-2.5 sm:gap-3" :style="{ gridTemplateColumns: `repeat(${length}, minmax(0, 1fr))` }" @click.self="focus()">
    <input
      v-for="(_, index) in digits"
      :id="index === 0 ? baseId : `${baseId}-${index}`"
      :key="index"
      :ref="el => setInputRef(el, index)"
      :value="digits[index]"
      type="text"
      inputmode="numeric"
      :autocomplete="index === 0 ? 'one-time-code' : 'off'"
      :maxlength="length"
      pattern="[0-9]"
      :required="required"
      :disabled="disabled"
      :aria-label="tr('{0}第 {1} 位', [label || tr('验证码'), index + 1])"
      class="aspect-square w-full rounded-xl border border-base-300/80 bg-base-200 text-center font-mono text-xl font-semibold tabular-nums text-base-content outline-none transition-all focus:border-base-content/60 focus:ring-2 focus:ring-base-content/15 disabled:cursor-not-allowed disabled:opacity-50"
      @pointerdown="handlePointerDown($event, index)"
      @click="focus(index)"
      @input="handleInput($event, index)"
      @keydown="handleKeydown($event, index)"
      @paste="handlePaste($event, index)"
    />
  </div>
</template>
