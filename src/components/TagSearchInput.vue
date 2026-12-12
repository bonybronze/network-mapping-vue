<script setup>
import { onBeforeUnmount, onMounted, ref, useId } from 'vue'

const props = defineProps({
  inputId: String,
  items: { type: Array, default: () => [] },
  search: { type: String, default: '' },
  placeholder: { type: String, required: true },
  removeLabel: { type: String, required: true },
  disabled: Boolean,
  inlineOptions: Boolean,
  maxlength: { type: Number, default: 80 },
})
const emit = defineEmits(['update:search', 'remove', 'enter', 'focus', 'blur'])
const id = props.inputId || useId()
const open = ref(false)
const root = ref(null), searchInput = ref(null)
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
  // A pointer click must finish before inline results collapse and move its
  // target (e.g. Save). Keyboard/programmatic focus changes close immediately.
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
  <div ref="root" class="relative min-w-0 space-y-2" @focusin="focusWithin" @focusout="closeOnFocusOut">
    <label class="sr-only" :for="id">{{ placeholder }}</label>
    <div class="input flex h-auto max-h-40 min-h-12 w-full flex-wrap items-center gap-2 overflow-y-auto py-2" :class="{ 'opacity-60': disabled }" @click="focusSearch">
      <span v-for="item in items" :key="item.value" class="badge badge-ghost h-auto max-w-full gap-1 py-1 pr-1">
        <span class="max-w-48 truncate" :title="item.label">{{ item.label }}</span>
        <slot name="tag" :item="item" />
        <button type="button" class="shrink-0 rounded-full px-1 hover:bg-base-300" :disabled="disabled" :aria-label="`${removeLabel} ${item.label}`" @click.stop="emit('remove', item.value)">×</button>
      </span>
      <input :id="id" ref="searchInput" :value="search" class="min-w-32 flex-1 bg-transparent outline-none" type="search" :maxlength="maxlength" :placeholder="placeholder" :disabled="disabled" :aria-expanded="open" :aria-controls="open ? `${id}-options` : undefined" @input="focusWithin(); emit('update:search', $event.target.value)" @focus="open = true" @keydown.enter.prevent="emit('enter', search)" @keydown.esc.stop="open = false" />
    </div>
    <div v-if="open" :id="`${id}-options`" class="mt-1 w-full rounded-box border border-base-300 bg-base-100 p-2 shadow-lg" :class="inlineOptions ? '' : 'absolute z-10'" @mousedown.prevent @click="focusSearch">
      <slot />
    </div>
  </div>
</template>
