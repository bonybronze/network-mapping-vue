<script setup>
import { tr } from '../i18n/index.js'
import { onBeforeUnmount, onMounted, ref, useId, watch } from 'vue'

const props = defineProps({
  inputId: String,
  items: { type: Array, default: () => [] },
  search: { type: String, default: '' },
  placeholder: { type: String, required: true },
  removeLabel: { type: String, required: true },
  disabled: Boolean,
  batchPaste: Boolean,
  maxlength: { type: Number, default: 80 },
})
const emit = defineEmits(['update:search', 'remove', 'enter', 'focus', 'blur'])
const id = props.inputId || useId()
const open = ref(false)
const root = ref(null), searchInput = ref(null)
const panel = ref(null)

const pasteTooLong = ref(false)
function paste(event) {
  if (!props.batchPaste || props.disabled) return
  const text = event.clipboardData?.getData('text/plain')
  if (!text || !/[\r\n]/.test(text)) return
  // Search inputs strip line breaks before the native input event.
  event.preventDefault()
  const input = event.currentTarget
  const batch = text.replace(/[\r\n]+/g, ',')
  pasteTooLong.value = input.value.length - (input.selectionEnd - input.selectionStart) + batch.length > props.maxlength
  if (pasteTooLong.value) return
  input.setRangeText(batch, input.selectionStart, input.selectionEnd, 'end')
  input.dispatchEvent(new Event('input', { bubbles: true }))
}

// A manual popover stays inside the picker's focus and click boundary, even
// when the browser paints it above a scrolling dialog.
watch(panel, (element, _, cleanup) => {
  if (!element) return
  const anchor = root.value
  const viewport = window.visualViewport
  function position() {
    const rect = anchor.getBoundingClientRect()
    const top = viewport?.offsetTop ?? 0
    const left = viewport?.offsetLeft ?? 0
    const bottom = top + (viewport?.height ?? window.innerHeight)
    const right = left + (viewport?.width ?? document.documentElement.clientWidth)
    const gap = 6
    const above = rect.top - top - gap * 2
    const below = bottom - rect.bottom - gap * 2
    const flip = below < 320 && above > below
    const width = Math.min(rect.width, right - left - gap * 2)
    Object.assign(element.style, {
      width: width + 'px',
      left: Math.max(left + gap, Math.min(rect.left, right - width - gap)) + 'px',
      top: (flip ? rect.top - gap : rect.bottom + gap) + 'px',
      transform: flip ? 'translateY(-100%)' : '',
      maxHeight: Math.max(0, flip ? above : below) + 'px',
    })
  }
  function trackScroll(event) {
    if (!element.contains(event.target)) position()
  }
  position()
  element.showPopover?.()
  const resize = new ResizeObserver(position)
  resize.observe(anchor)
  const visibility = new IntersectionObserver(([entry]) => {
    if (!entry.isIntersecting && panel.value === element) blurWindow()
  })
  visibility.observe(anchor)
  document.addEventListener('scroll', trackScroll, true)
  window.addEventListener('resize', position)
  viewport?.addEventListener('resize', position)
  viewport?.addEventListener('scroll', position)
  cleanup(() => {
    resize.disconnect()
    visibility.disconnect()
    document.removeEventListener('scroll', trackScroll, true)
    window.removeEventListener('resize', position)
    viewport?.removeEventListener('resize', position)
    viewport?.removeEventListener('scroll', position)
  })
}, { flush: 'post' })

let pointerDown = false
let focused = false
function focusWithin() {
  if (!focused && (document.activeElement === searchInput.value || open.value)) { focused = true; emit('focus') }
}
function leaveFocus() {
  if (focused) { focused = false; emit('blur') }
}
function focusSearch() {
  if (!props.disabled) { searchInput.value?.focus(); focusWithin(); open.value = true }
}
function startPointer() { pointerDown = true }
function endPointer() { pointerDown = false }
function closeOutside(event) {
  // The selected/pagination button can be removed while its click bubbles.
  if (!event.composedPath().includes(root.value)) { open.value = false; leaveFocus() }
}
function closeOnFocusOut(event) {
  // Disabling a chosen result or paging button can move focus to the body.
  // Keep that interaction inside the picker instead of cancelling its request.
  if (!event.relatedTarget && open.value && event.target !== searchInput.value) { focusSearch(); return }
  // Keep the panel mounted through pointer clicks on its options.
  if (!event.currentTarget.contains(event.relatedTarget)) {
    leaveFocus()
    if (!pointerDown) open.value = false
  }
}
function cancelPointer() {
  pointerDown = false
  if (!root.value?.contains(document.activeElement)) { open.value = false; leaveFocus() }
}
function blurWindow() { pointerDown = false; open.value = false; leaveFocus() }
onMounted(() => {
  document.addEventListener('pointerdown', startPointer, true)
  // Touch compatibility mouse events may focus a button after pointerup.
  document.addEventListener('mouseup', endPointer, true)
  document.addEventListener('pointercancel', cancelPointer, true)
  document.addEventListener('click', closeOutside)
  window.addEventListener('blur', blurWindow)
})
onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', startPointer, true)
  document.removeEventListener('mouseup', endPointer, true)
  document.removeEventListener('pointercancel', cancelPointer, true)
  document.removeEventListener('click', closeOutside)
  window.removeEventListener('blur', blurWindow)
})
</script>

<template>
  <div ref="root" class="relative min-w-0" @focusin="focusWithin" @focusout="closeOnFocusOut">
    <label class="sr-only" :for="id">{{ placeholder }}</label>
    <div class="input flex h-auto max-h-40 min-h-12 w-full flex-wrap items-center gap-2 overflow-y-auto py-2" :class="{ 'opacity-60': disabled }" @click="focusSearch">
      <span v-for="item in items" :key="item.value" class="badge badge-ghost h-auto max-w-full gap-1 py-1 pr-1">
        <span class="max-w-48 truncate" :title="item.label">{{ item.label }}</span>
        <slot name="tag" :item="item" />
        <button type="button" class="shrink-0 rounded-full px-1 hover:bg-base-300" :disabled="disabled" :aria-label="`${removeLabel} ${item.label}`" @click.stop="emit('remove', item.value)">×</button>
      </span>
      <input :id="id" ref="searchInput" :value="search" class="min-w-32 flex-1 bg-transparent outline-none" type="search" :maxlength="maxlength" :placeholder="placeholder" :disabled="disabled" :aria-expanded="open" :aria-controls="open ? `${id}-options` : undefined" @paste="paste" @input="pasteTooLong = false; open = true; focusWithin(); emit('update:search', $event.target.value)" @focus="open = true" @keydown.enter.prevent="emit('enter', search)" @keydown.esc.stop.prevent="open = false" />
    </div>
    <p v-if="pasteTooLong" role="alert" class="text-xs text-error">{{ tr('粘贴内容过长，请分批添加。') }}</p>
    <div v-if="open" :id="`${id}-options`" ref="panel" popover="manual" class="fixed inset-auto z-50 m-0 overflow-y-auto overscroll-contain rounded-box border border-base-300 bg-base-100 p-2 text-base-content shadow-lg" @mousedown.prevent @click="focusSearch">
      <slot />
    </div>
  </div>
</template>
