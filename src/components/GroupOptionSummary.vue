<script setup>
import { computed } from 'vue'
import { tr } from '../i18n/index.js'
import { groupKindLabel, groupOptionSummary } from '../utils/configGroups'
const props = defineProps({ group: { type: Object, required: true } })
const summary = computed(() => groupOptionSummary(props.group) || groupKindLabel(props.group.kind))
const count = computed(() => props.group.item_count ?? (props.group.values || props.group.preview || []).length)
</script>

<template>
  <span class="flex min-w-0 items-center gap-2 text-xs">
    <span class="min-w-0 flex-1 truncate opacity-60" :title="summary">{{ summary }}</span>
    <span v-if="group.kind !== 'user'" class="badge badge-soft badge-sm shrink-0 whitespace-nowrap border-transparent bg-base-content/10 text-base-content/70" :aria-label="tr('共 {0} 条', [count])">{{ tr('{0}条', [count]) }}</span>
  </span>
</template>
