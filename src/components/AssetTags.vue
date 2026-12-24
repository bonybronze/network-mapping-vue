<script setup>
import { computed } from 'vue'
import { tr } from '../i18n/index.js'
import { isTagExpired, tagTooltip } from '../utils/assetTags.js'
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
  const base = tag.kind === 'malicious'
    ? 'badge-error'
    : tag.kind === 'benign'
      ? 'badge-success'
      : 'badge-info'
  return isTagExpired(tag) ? `${base} badge-outline border-dashed opacity-70` : base
}
</script>

<template>
  <span v-if="tags.length" class="inline-flex min-w-0 max-w-full flex-wrap items-center gap-1">
    <AutoTooltip v-for="tag in visibleTags" :key="tag.id" :content="tagTooltip(tag)" :copyable="false">
      <span tabindex="0" class="badge rounded max-w-full" :class="[tagClass(tag), size === 'xs' ? 'badge-xs' : 'badge-sm']">
        <span class="truncate" :class="limit > 0 ? 'max-w-24' : 'max-w-64'">{{ tag.name }}</span>
        <span v-if="isTagExpired(tag)" class="ml-1 shrink-0 opacity-85">({{ tr('已过期') }})</span>
      </span>
    </AutoTooltip>
    <AutoTooltip v-if="hiddenCount" :copyable="false">
      <button type="button" class="badge badge-ghost cursor-help" :class="size === 'xs' ? 'badge-xs' : 'badge-sm'" :aria-label="tr('查看全部标签')">
        +{{ hiddenCount }}
      </button>
      <template #content>
        <ul class="max-h-64 space-y-2 overflow-y-auto">
          <li v-for="tag in tags" :key="tag.id">
            <span class="font-medium">{{ tag.name }}</span>
            <span v-if="isTagExpired(tag)" class="ml-1 text-xs opacity-70">({{ tr('已过期') }})</span>
            <p v-if="tag.description" class="opacity-70">{{ tag.description }}</p>
            <p v-if="tag.assigned_at || tag.expires_at" class="text-xs opacity-65">{{ tagTooltip(tag) }}</p>
          </li>
        </ul>
      </template>
    </AutoTooltip>
  </span>
</template>
