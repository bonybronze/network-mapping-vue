<script setup>
import { computed, ref, watch } from 'vue'
import AutoTooltip from '@/components/AutoTooltip.vue'

// Field value with an ellipsis and a full-text tooltip only when clipped.
const props = defineProps({
  text: { type: [String, Number], default: '-' },
  lines: { type: Number, default: 3 },
})
const display = computed(() => (props.text === '' || props.text == null ? '-' : String(props.text)))
const clampClass = computed(() => ({ 1: 'truncate', 2: 'line-clamp-2', 3: 'line-clamp-3', 4: 'line-clamp-4' }[props.lines] || 'line-clamp-3'))
const el = ref(null)
const clamped = ref(false)

function measure() {
  const node = el.value
  clamped.value = Boolean(node && (props.lines === 1
    ? node.scrollWidth > node.clientWidth
    : node.scrollHeight > node.clientHeight + 1))
}

watch(el, (node, _previous, onCleanup) => {
  measure()
  if (node && typeof ResizeObserver !== 'undefined') {
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    onCleanup(() => observer.disconnect())
  }
}, { flush: 'post' })
watch([display, () => props.lines], measure, { flush: 'post' })
</script>

<template>
  <AutoTooltip :content="display" :disabled="!clamped || display === '-'">
    <span
      ref="el"
      class="block min-w-0 break-words"
      :class="clampClass"
      :tabindex="lines === 1 && clamped && display !== '-' ? 0 : undefined"
    >{{ display }}</span>
  </AutoTooltip>
</template>
