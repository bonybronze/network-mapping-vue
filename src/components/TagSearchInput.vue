<script setup>
import { ref, useId } from 'vue'

const props = defineProps({
  items: { type: Array, default: () => [] },
  search: { type: String, default: '' },
  placeholder: { type: String, required: true },
  removeLabel: { type: String, required: true },
  disabled: Boolean,
  inlineOptions: Boolean,
  maxlength: { type: Number, default: 80 },
})
const emit = defineEmits(['update:search', 'remove', 'enter'])
const id = useId()
// Inline results participate in form layout. Keep them visible on focus-out so
// a pointer-down on Save cannot collapse the panel and move the button away.
const open = ref(props.inlineOptions)
const searchInput = ref(null)
</script>

<template>
  <div class="relative min-w-0 space-y-2" @focusout="event => { if (!inlineOptions && !event.currentTarget.contains(event.relatedTarget)) open = false }">
    <label class="sr-only" :for="id">{{ placeholder }}</label>
    <div class="input flex h-auto max-h-40 min-h-12 w-full flex-wrap items-center gap-2 overflow-y-auto py-2" :class="{ 'opacity-60': disabled }" @click="searchInput?.focus()">
      <span v-for="item in items" :key="item.value" class="badge badge-ghost h-auto max-w-full gap-1 py-1 pr-1">
        <span class="max-w-48 truncate">{{ item.label }}</span>
        <slot name="tag" :item="item" />
        <button type="button" class="shrink-0 rounded-full px-1 hover:bg-base-300" :disabled="disabled" :aria-label="`${removeLabel} ${item.label}`" @click.stop="emit('remove', item.value)">×</button>
      </span>
      <input :id="id" ref="searchInput" :value="search" class="min-w-32 flex-1 bg-transparent outline-none" type="search" :maxlength="maxlength" :placeholder="placeholder" :disabled="disabled" :aria-expanded="open" :aria-controls="open ? `${id}-options` : undefined" @input="emit('update:search', $event.target.value)" @focus="open = true" @keydown.enter.prevent="emit('enter', search)" @keydown.esc.stop="open = false" />
    </div>
    <div v-if="open" :id="`${id}-options`" class="mt-1 w-full rounded-box border border-base-300 bg-base-100 p-2 shadow-lg" :class="inlineOptions ? '' : 'absolute z-10'">
      <slot />
    </div>
  </div>
</template>
