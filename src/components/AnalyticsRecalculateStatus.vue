<script setup>
import { computed, inject, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { tr } from '@/i18n/index.js'
import { formatDate, formatDateTime } from '@/i18n/time.js'
import http from '@/utils/http'
import { vStatusPopover } from '@/utils/statusPopover.js'

const emit = defineEmits(['completed'])
const isAdmin = inject('isAdmin', ref(false))
const adminFlag = computed(() => (typeof isAdmin === 'object' && isAdmin !== null && 'value' in isAdmin ? Boolean(isAdmin.value) : Boolean(isAdmin)))

const task = ref({ status: 'idle', active: false })
const open = ref(false)
const actionPending = ref('')
const actionError = ref('')

let pollTimer = null
let closeTimer = null
let controller = null
let disposed = false
let wasActive = false
let statusFailures = 0

const visible = computed(() => adminFlag.value && ['running', 'retrying', 'failed'].includes(task.value?.status))
const isFailed = computed(() => task.value?.status === 'failed')
const isRetrying = computed(() => task.value?.status === 'retrying')

const badgeClass = computed(() => {
  if (isFailed.value) return 'badge-error'
  if (isRetrying.value) return 'badge-warning'
  return 'badge-info'
})

const dotClass = computed(() => {
  if (isFailed.value) return 'status-error'
  if (isRetrying.value) return 'status-warning animate-pulse'
  return 'status-info animate-pulse'
})

const progressClass = computed(() => {
  if (isFailed.value) return 'progress-error'
  if (isRetrying.value) return 'progress-warning'
  return 'progress-info'
})

const badgeLabel = computed(() => {
  if (isFailed.value) return tr('重新统计失败')
  if (isRetrying.value) return tr('重新统计重试中')
  if (Number.isInteger(task.value?.progress_percent)) {
    return tr('正在重新统计 {0}%', [task.value.progress_percent])
  }
  return tr('正在重新统计')
})

const statusTitle = computed(() => {
  if (isFailed.value) return tr('重新统计失败')
  if (isRetrying.value) return tr('重新统计重试中')
  return tr('正在重新统计')
})

const scopeText = computed(() => {
  if (task.value?.scope === 'all') return tr('全部数据')
  if (task.value?.start_at && task.value?.end_at) {
    const startLabel = formatDate(task.value.start_at)
    const endExclusive = Date.parse(task.value.end_at)
    const endLabel = Number.isFinite(endExclusive) ? formatDate(new Date(endExclusive - 1)) : formatDate(task.value.end_at)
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

function schedulePoll(retryingRequest = false) {
  clearPoll()
  if (disposed || !adminFlag.value) return
  if (retryingRequest || ['running', 'retrying'].includes(task.value?.status)) {
    const delay = retryingRequest ? Math.min(3000 * 2 ** Math.min(statusFailures - 1, 4), 30000) : 3000
    pollTimer = setTimeout(refresh, delay)
  }
}

async function refresh() {
  if (disposed || !adminFlag.value) {
    task.value = { status: 'idle', active: false }
    clearPoll()
    return
  }
  controller?.abort()
  const request = new AbortController()
  controller = request
  clearPoll()
  try {
    const response = await http.get('/api/analysis/recalculate/status', { signal: request.signal })
    if (disposed || request.signal.aborted) return
    statusFailures = 0
    const next = response.data?.data || { status: 'idle', active: false }
    const nowActive = ['running', 'retrying'].includes(next.status)
    task.value = next
    if (wasActive && next.status === 'idle') {
      open.value = false
      emit('completed')
    }
    wasActive = nowActive
    if (next.status === 'idle') open.value = false
    schedulePoll()
  } catch (error) {
    if (disposed || request.signal.aborted || error?.code === 'ERR_CANCELED') return
    statusFailures += 1
    schedulePoll(true)
  }
}

function trackSubmittedTask(queued) {
  if (queued) wasActive = true
  return refresh()
}

async function runAction(kind) {
  if (actionPending.value) return
  actionPending.value = kind
  actionError.value = ''
  try {
    const url = kind === 'cancel' ? '/api/analysis/recalculate/cancel' : '/api/analysis/recalculate/restart'
    const response = await http.post(url)
    if (response.data?.success !== true) throw new Error()
    wasActive = kind === 'restart'
    if (kind === 'cancel') {
      open.value = false
    }
    await refresh()
  } catch (error) {
    actionError.value = error?.response?.data?.message || (kind === 'cancel' ? tr('取消统计任务失败，请稍后重试。') : tr('重新开始统计失败，请稍后重试。'))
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

watch(adminFlag, (enabled) => {
  if (enabled) refresh()
  else {
    controller?.abort()
    statusFailures = 0
    wasActive = false
    clearPoll()
    task.value = { status: 'idle', active: false }
    open.value = false
  }
})

onMounted(() => {
  if (adminFlag.value) refresh()
})

onBeforeUnmount(() => {
  disposed = true
  clearPoll()
  if (closeTimer) clearTimeout(closeTimer)
  controller?.abort()
})

defineExpose({ refresh, trackSubmittedTask, task, visible, runAction })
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
          <span v-if="Number.isInteger(task.progress_percent)" class="font-mono text-[11px] opacity-70">
            {{ task.progress_percent }}%
          </span>
        </div>

        <progress
          v-if="Number.isInteger(task.progress_percent)"
          class="progress h-1.5 w-full"
          :class="progressClass"
          :value="task.progress_percent"
          max="100"
        ></progress>
        <progress
          v-else-if="!isFailed"
          class="progress h-1.5 w-full"
          :class="progressClass"
        ></progress>

        <dl class="space-y-1 text-[11px]">
          <div class="flex justify-between gap-2">
            <dt class="shrink-0 opacity-60">{{ tr('重算范围') }}</dt>
            <dd class="truncate text-right font-medium">{{ scopeText }}</dd>
          </div>
          <div v-if="task.requested_at" class="flex justify-between gap-2">
            <dt class="shrink-0 opacity-60">{{ tr('发起时间') }}</dt>
            <dd class="text-right font-mono">{{ formatDateTime(task.requested_at) }}</dd>
          </div>
          <div v-if="task.es_days_total" class="flex justify-between gap-2">
            <dt class="shrink-0 opacity-60">{{ tr('观测扫描进度') }}</dt>
            <dd class="text-right font-mono">
              {{ tr('{0} / {1} 天', [task.es_days_completed ?? 0, task.es_days_total]) }}
              <span v-if="task.es_processed_executions > 0" class="opacity-70">
                · {{ tr('{0} 次执行', [task.es_processed_executions]) }}
              </span>
            </dd>
          </div>
          <div v-else-if="task.es_processed_executions > 0" class="flex justify-between gap-2">
            <dt class="shrink-0 opacity-60">{{ tr('已处理执行') }}</dt>
            <dd class="text-right font-mono">{{ task.es_processed_executions }}</dd>
          </div>
          <div v-if="task.local_total > 0" class="flex justify-between gap-2">
            <dt class="shrink-0 opacity-60">{{ tr('本地快照进度') }}</dt>
            <dd class="text-right font-mono">{{ task.local_completed }} / {{ task.local_total }}</dd>
          </div>
          <div v-if="task.pending_jobs > 1" class="flex justify-between gap-2">
            <dt class="shrink-0 opacity-60">{{ tr('排队任务') }}</dt>
            <dd class="text-right font-mono">{{ task.pending_jobs }}</dd>
          </div>
        </dl>

        <div
          v-if="task.last_error"
          class="rounded-md px-2 py-1.5 text-[11px] break-words"
          :class="isFailed ? 'bg-error/10 text-error' : 'bg-warning/10 text-warning'"
        >
          <span v-if="isRetrying && task.es_attempts > 0" class="font-medium">
            {{ tr('第 {0} 次重试：', [task.es_attempts]) }}
          </span>
          {{ task.last_error }}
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
