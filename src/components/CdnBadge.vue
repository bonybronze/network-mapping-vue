<script setup>
import { computed } from 'vue'
import { tr } from '../i18n/index.js'
import {
  cdnFrontingLabel,
  cdnKindLabel,
  cdnStatusBadgeClass,
  cdnStatusLabel,
  cdnSummaryText,
} from '../utils/cdn.js'

const props = defineProps({
  cdn: { type: Object, default: null },
  fronting: { type: String, default: '' },
  compact: Boolean,
  showExpired: Boolean,
})

const visible = computed(() => {
  const c = props.cdn
  if (!c) return false
  if (c.is_cdn) return true
  if (c.status === 'suspected') return true
  if (props.showExpired && c.status === 'expired') return true
  return false
})
const isExpired = computed(() => props.cdn?.status === 'expired')

const titleText = computed(() => {
  if (!props.cdn) return ''
  const parts = [cdnSummaryText(props.cdn)]
  if (props.cdn.kind) parts.push(cdnKindLabel(props.cdn.kind))
  if (typeof props.cdn.score === 'number') parts.push(`${tr('评分')} ${props.cdn.score}`)
  const front = cdnFrontingLabel(props.fronting)
  if (front) parts.push(front)
  return parts.filter(Boolean).join(' | ')
})
</script>

<template>
  <span v-if="visible" class="inline-flex flex-wrap items-center gap-1" :title="titleText">
    <span class="badge badge-soft" :class="[cdnStatusBadgeClass(cdn.status), compact ? 'badge-xs' : 'badge-sm', isExpired ? 'opacity-65 line-through' : '']">
      {{ cdn.provider || cdnKindLabel(cdn.kind) }}
    </span>
    <span v-if="!compact && cdn.status" class="text-xs opacity-70">{{ cdnStatusLabel(cdn.status) }}</span>
    <span v-if="cdn.layered" class="badge badge-outline badge-xs">{{ tr('多层') }}</span>
    <span v-if="cdn.conflict" class="badge badge-error badge-soft badge-xs">{{ tr('冲突') }}</span>
    <span v-if="fronting && fronting !== 'none'" class="badge badge-ghost badge-xs">{{ cdnFrontingLabel(fronting) }}</span>
  </span>
</template>
