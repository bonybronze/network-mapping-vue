<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { tr } from '@/i18n/index.js'
import { formatDate, formatDateTime } from '@/i18n/time.js'
import http from '@/utils/http'
import { vStatusPopover } from '@/utils/statusPopover.js'

const props = defineProps({
  backfill: { type: Object, default: null },
  revision: { type: Number, default: null },
})

const emit = defineEmits(['updated', 'refresh'])

const open = ref(false)
const actionPending = ref('')
const actionError = ref('')

let pollTimer = null
let closeTimer = null
let disposed = false

const visible = computed(() => Boolean(props.backfill && ['queued', 'running', 'paused', 'failed'].includes(props.backfill.status)))
const isFailed = computed(() => props.backfill?.status === 'failed')
const isPaused = computed(() => props.backfill?.status === 'paused')
const isRetrying = computed(() => ['queued', 'running'].includes(props.backfill?.status) && Boolean(props.backfill?.last_error))

const badgeClass = computed(() => {
  if (isFailed.value) return 'badge-error'
  if (isRetrying.value || isPaused.value) return 'badge-warning'
  return 'badge-info'
})

const dotClass = computed(() => {
  if (isFailed.value) return 'status-error'
  if (isRetrying.value) return 'status-warning animate-pulse'
  if (isPaused.value) return 'status-warning'
  return 'status-info animate-pulse'
})

const progressClass = computed(() => {
  if (isFailed.value) return 'progress-error'
  if (isRetrying.value || isPaused.value) return 'progress-warning'
  return 'progress-info'
})

const badgeLabel = computed(() => {
  if (isFailed.value) return tr('重新识别失败')
  if (isPaused.value) return tr('重新识别已暂停')
  if (isRetrying.value) return tr('重新识别重试中')
  if (Number.isInteger(props.backfill?.progress_percent)) {
    return tr('正在重新识别 {0}%', [props.backfill.progress_percent])
  }
  return tr('正在重新识别')
})

const statusTitle = computed(() => {
  if (isFailed.value) return tr('重新识别失败')
  if (isPaused.value) return tr('重新识别已暂停')
  if (isRetrying.value) return tr('重新识别重试中')
  return tr('正在重新识别')
})

const modeText = computed(() => {
  if (props.backfill?.mode === 'all') return tr('全部（含历史任务投影）')
  if (props.backfill?.mode === 'existing') return tr('已有识别结果')
  return tr('存量更新')
})

const timeRangeText = computed(() => {
  if (props.backfill?.start_at && props.backfill?.end_at) {
    const startLabel = formatDate(props.backfill.start_at)
    const endExclusive = Date.parse(props.backfill.end_at)
    const endLabel = Number.isFinite(endExclusive) ? formatDate(new Date(endExclusive - 1)) : formatDate(props.backfill.end_at)
    return startLabel === endLabel ? startLabel : tr('{0} 至 {1}', [startLabel, endLabel])
  }
  return tr('全部数据')
})

function clearPoll() {
  if (pollTimer) {
    clearTimeout(pollTimer)
    pollTimer = null
  }
}

function schedulePoll() {
  clearPoll()
  if (disposed) return
  if (['queued', 'running'].includes(props.backfill?.status)) {
    pollTimer = setTimeout(() => {
      emit('refresh')
      schedulePoll()
    }, 3000)
  }
}

watch(
  () => props.backfill?.status,
  (nextStatus) => {
    if (!['queued', 'running', 'paused', 'failed'].includes(nextStatus)) {
      open.value = false
    }
    actionError.value = ''
    schedulePoll()
  },
  { immediate: true },
)

async function runAction(kind) {
  if (actionPending.value || !props.backfill?.run_id) return
  const revision = props.revision ?? props.backfill.revision
  if (revision == null) return
  actionPending.value = kind
  actionError.value = ''
  try {
    const response = await http.post(`/api/product-rules/backfill/${kind}`, {
      revision,
      run_id: props.backfill.run_id,
    })
    if (response.data?.success !== true) throw new Error()
    if (kind === 'cancel') open.value = false
    emit('updated', response.data.data)
  } catch (error) {
    actionError.value = error?.response?.data?.message || (kind === 'cancel' ? tr('取消识别任务失败，请稍后重试。') : tr('重新开始识别失败，请稍后重试。'))
  } finally {
    actionPending.value = ''
  }
}

function openPopover() {
  if (closeTimer) {
    clearTimeout(closeTimer)
    closeTimer = null
  }
  open.value = true
}

function scheduleClose() {
  if (closeTimer) clearTimeout(closeTimer)
  closeTimer = setTimeout(() => {
    open.value = false
  }, 150)
}

function handleFocusOut(event) {
  if (!event.currentTarget?.contains(event.relatedTarget)) {
    open.value = false
  }
}

onBeforeUnmount(() => {
  disposed = true
  clearPoll()
  if (closeTimer) clearTimeout(closeTimer)
})

defineExpose({ visible, runAction })
</script>

<template>
  <div
    v-if="visible"
    class="relative inline-flex items-center"
    @mouseenter="openPopover"
    @mouseleave="scheduleClose"
    @focusin="openPopover"
    @focusout="handleFocusOut"
    @keydown.esc="open = false"
  >
    <button
      type="button"
      class="badge badge-soft gap-1.5 cursor-pointer select-none border-0 text-xs font-medium"
      :class="badgeClass"
      :aria-expanded="open"
      @click="openPopover"
    >
      <span class="status status-xs" :class="dotClass" aria-hidden="true"></span>
      <span>{{ badgeLabel }}</span>
    </button>

    <div
      v-if="open"
      role="tooltip"
      v-status-popover="() => open = false"
      class="absolute left-0 top-full z-40 w-80 max-w-[calc(100vw-2rem)] pt-2"
      @mouseenter="openPopover"
      @mouseleave="scheduleClose"
    >
      <div class="rounded-box border border-base-300 bg-base-100 p-3 text-xs text-base-content shadow-lg space-y-2.5">
        <div class="flex items-center justify-between gap-2">
          <span class="flex items-center gap-1.5 font-semibold">
            <span class="status status-xs" :class="dotClass" aria-hidden="true"></span>
            {{ statusTitle }}
          </span>
          <span v-if="Number.isInteger(backfill.progress_percent)" class="font-mono text-[11px] opacity-70">
            {{ backfill.progress_percent }}%
          </span>
        </div>

        <progress
          v-if="Number.isInteger(backfill.progress_percent)"
          class="progress h-1.5 w-full"
          :class="progressClass"
          :value="backfill.progress_percent"
          max="100"
        ></progress>
        <progress
          v-else-if="!isFailed && !isPaused"
          class="progress h-1.5 w-full"
          :class="progressClass"
        ></progress>

        <dl class="space-y-1 text-[11px]">
          <div class="flex justify-between gap-2">
            <dt class="shrink-0 opacity-60">{{ tr('重算范围') }}</dt>
            <dd class="truncate text-right font-medium">{{ timeRangeText }}</dd>
          </div>
          <div class="flex justify-between gap-2">
            <dt class="shrink-0 opacity-60">{{ tr('更新范围') }}</dt>
            <dd class="truncate text-right font-medium">{{ modeText }}</dd>
          </div>
          <div class="flex justify-between gap-2">
            <dt class="shrink-0 opacity-60">{{ tr('规则版本') }}</dt>
            <dd class="text-right font-mono">v{{ backfill.revision }}</dd>
          </div>
          <div v-if="backfill.requested_at" class="flex justify-between gap-2">
            <dt class="shrink-0 opacity-60">{{ tr('发起时间') }}</dt>
            <dd class="text-right font-mono">{{ formatDateTime(backfill.requested_at) }}</dd>
          </div>
          <div v-else-if="backfill.updated_at" class="flex justify-between gap-2">
            <dt class="shrink-0 opacity-60">{{ tr('更新时间') }}</dt>
            <dd class="text-right font-mono">{{ formatDateTime(backfill.updated_at) }}</dd>
          </div>
          <div v-if="backfill.total_slices > 0" class="flex justify-between gap-2">
            <dt class="shrink-0 opacity-60">{{ tr('分片进度') }}</dt>
            <dd class="text-right font-mono">{{ backfill.completed_slices ?? 0 }} / {{ backfill.total_slices }}</dd>
          </div>
          <div class="flex justify-between gap-2">
            <dt class="shrink-0 opacity-60">{{ tr('已检查 / 已更新') }}</dt>
            <dd class="text-right font-mono">{{ backfill.processed ?? 0 }} / {{ backfill.updated ?? 0 }}</dd>
          </div>
          <div v-if="backfill.skipped > 0" class="flex justify-between gap-2">
            <dt class="shrink-0 opacity-60">{{ tr('已跳过') }}</dt>
            <dd class="text-right font-mono">{{ backfill.skipped }}</dd>
          </div>
        </dl>

        <div
          v-if="backfill.last_error"
          class="rounded-md px-2 py-1.5 text-[11px] break-words"
          :class="isFailed ? 'bg-error/10 text-error' : 'bg-warning/10 text-warning'"
        >
          <span v-if="isRetrying && backfill.attempts > 0" class="font-medium">
            {{ tr('第 {0} 次重试：', [backfill.attempts]) }}
          </span>
          {{ backfill.last_error }}
        </div>

        <p v-if="actionError" role="alert" class="text-[11px] text-error">{{ actionError }}</p>

        <div class="flex items-center justify-end gap-1.5 border-t border-base-300 pt-2">
          <button
            type="button"
            class="btn btn-xs btn-soft"
            :class="isFailed ? 'btn-primary' : ''"
            :disabled="Boolean(actionPending)"
            @click="runAction('restart')"
          >
            <span v-if="actionPending === 'restart'" class="loading loading-spinner loading-xs"></span>
            {{ tr('重新开始') }}
          </button>
          <button
            type="button"
            class="btn btn-xs btn-soft btn-error"
            :disabled="Boolean(actionPending)"
            @click="runAction('cancel')"
          >
            <span v-if="actionPending === 'cancel'" class="loading loading-spinner loading-xs"></span>
            {{ tr('取消') }}
          </button>
        </div>
      </div>
    </div>
  </div>
</template>
