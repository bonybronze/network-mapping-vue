<script setup>
import { computed } from 'vue'
import { tr } from '../i18n/index.js'
import AutoTooltip from './AutoTooltip.vue'

const props = defineProps({
  tags: {
    type: Array,
    default: () => [],
  },
  limit: {
    type: Number,
    default: 0,
  },
  size: {
    type: String,
    default: 'sm',
  },
})

const visibleTags = computed(() => props.limit > 0 ? props.tags.slice(0, props.limit) : props.tags)
const hiddenCount = computed(() => Math.max(0, props.tags.length - visibleTags.value.length))

function tagClass(tag) {
  if (tag.kind === 'malicious') return 'badge-error'
  if (tag.kind === 'benign') return 'badge-success'
  return 'badge-info'
}
</script>

<template>
  <span v-if="tags.length" class="inline-flex min-w-0 max-w-full flex-wrap items-center gap-1">
    <AutoTooltip v-for="tag in visibleTags" :key="tag.id" :content="[tag.name, tag.description].filter(Boolean).join(' — ')" :copyable="false">
      <span tabindex="0" class="badge rounded max-w-full" :class="[tagClass(tag), size === 'xs' ? 'badge-xs' : 'badge-sm']">
        <span class="truncate" :class="limit > 0 ? 'max-w-24' : 'max-w-64'">{{ tag.name }}</span>
      </span>
    </AutoTooltip>
    <AutoTooltip v-if="hiddenCount" :copyable="false">
      <button type="button" class="badge badge-ghost cursor-help" :class="size === 'xs' ? 'badge-xs' : 'badge-sm'" :aria-label="tr('查看全部标签')">
        +{{ hiddenCount }}
      </button>
      <template #content>
        <ul class="max-h-64 space-y-2 overflow-y-auto">
          <li v-for="tag in tags" :key="tag.id"><span class="font-medium">{{ tag.name }}</span><p v-if="tag.description" class="opacity-70">{{ tag.description }}</p></li>
        </ul>
      </template>
    </AutoTooltip>
  </span>
</template>
