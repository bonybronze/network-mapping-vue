<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { tr } from '@/i18n/index.js'
import { formatDate, formatDateTime } from '@/i18n/time.js'
import http from '@/utils/http'
import { vStatusPopover } from '@/utils/statusPopover.js'

const emit = defineEmits(['completed', 'status-change'])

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

const visible = computed(() => ['running', 'retrying', 'failed'].includes(task.value?.status))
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
  if (isFailed.value) return tr('重新识别失败')
  if (isRetrying.value) return tr('重新识别重试中')
  if (Number.isInteger(task.value?.progress_percent)) {
    return tr('正在重新识别 {0}%', [task.value.progress_percent])
  }
  return tr('正在重新识别')
})

const statusTitle = computed(() => {
  if (isFailed.value) return tr('重新识别失败')
  if (isRetrying.value) return tr('重新识别重试中')
  return tr('正在重新识别')
})

const scopeText = computed(() => {
  if (task.value?.scope === 'range' && task.value?.start_at && task.value?.end_at) {
    const startLabel = formatDate(task.value.start_at)
    const endExclusive = Date.parse(task.value.end_at)
    const endLabel = Number.isFinite(endExclusive) ? formatDate(new Date(endExclusive - 1)) : formatDate(task.value.end_at)
    return startLabel === endLabel ? startLabel : tr('{0} 至 {1}', [startLabel, endLabel])
  }
  if (task.value?.scope === 'all') return tr('全量重新识别')
  if (task.value?.scope === 'web_backfill') return tr('补算历史 Web 证据')
  return tr('增量重算')
})

const targetText = computed(() => {
  const targets = Array.isArray(task.value?.targets) ? task.value.targets : []
  if (!targets.length) return ''
  return targets
    .map((target) => {
      if (target === 'current_endpoint') return tr('当前端点')
      if (target === 'domain_asset') return tr('域名资产')
      return target
    })
    .join(' / ')
})

function clearPoll() {
  if (pollTimer) {
    clearTimeout(pollTimer)
    pollTimer = null
  }
}

function schedulePoll(retryingRequest = false) {
  clearPoll()
  if (disposed) return
  if (retryingRequest || ['running', 'retrying'].includes(task.value?.status)) {
    const delay = retryingRequest ? Math.min(3000 * 2 ** Math.min(statusFailures - 1, 4), 30000) : 3000
    pollTimer = setTimeout(refresh, delay)
  }
}

async function refresh() {
  if (disposed) return
  controller?.abort()
  const request = new AbortController()
  controller = request
  clearPoll()
  try {
    const response = await http.get('/api/cdn/rebuild/status', { signal: request.signal })
    if (disposed || request.signal.aborted) return
    statusFailures = 0
    const next = response.data?.data || { status: 'idle', active: false }
    const nowActive = ['running', 'retrying'].includes(next.status)
    task.value = next
    emit('status-change', next)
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

function trackSubmittedTask() {
  wasActive = true
  return refresh()
}

async function runAction(kind) {
  if (actionPending.value) return
  actionPending.value = kind
  actionError.value = ''
  try {
    const url = kind === 'cancel' ? '/api/cdn/rebuild/cancel' : '/api/cdn/rebuild/restart'
    const response = await http.post(url)
    if (response.data?.success !== true) throw new Error()
    wasActive = kind === 'restart'
    if (kind === 'cancel') {
      open.value = false
    }
    await refresh()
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

onMounted(() => {
  refresh()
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
          <div v-if="targetText" class="flex justify-between gap-2">
            <dt class="shrink-0 opacity-60">{{ tr('目标范围') }}</dt>
            <dd class="truncate text-right font-medium">{{ targetText }}</dd>
          </div>
          <div v-if="task.requested_at" class="flex justify-between gap-2">
            <dt class="shrink-0 opacity-60">{{ tr('发起时间') }}</dt>
            <dd class="text-right font-mono">{{ formatDateTime(task.requested_at) }}</dd>
          </div>
          <div v-if="task.revision != null" class="flex justify-between gap-2">
            <dt class="shrink-0 opacity-60">{{ tr('规则版本') }}</dt>
            <dd class="text-right font-mono">v{{ task.revision }}</dd>
          </div>
          <div v-if="task.visited > 0 || task.estimated_total != null" class="flex justify-between gap-2">
            <dt class="shrink-0 opacity-60">{{ tr('已扫描文档') }}</dt>
            <dd class="text-right font-mono">
              <template v-if="task.estimated_total != null">
                {{ task.visited ?? 0 }} / {{ task.estimated_total }}
              </template>
              <template v-else>{{ task.visited ?? 0 }}</template>
            </dd>
          </div>
          <div v-if="task.written > 0 || task.visited > 0" class="flex justify-between gap-2">
            <dt class="shrink-0 opacity-60">{{ tr('已更新文档') }}</dt>
            <dd class="text-right font-mono">{{ task.written ?? 0 }}</dd>
          </div>
          <div v-if="task.legacy_total != null" class="flex justify-between gap-2">
            <dt class="shrink-0 opacity-60">{{ tr('历史记录补齐') }}</dt>
            <dd class="text-right font-mono">{{ task.legacy_visited ?? 0 }} / {{ task.legacy_total }}</dd>
          </div>
          <div v-if="task.total_jobs > 1" class="flex justify-between gap-2">
            <dt class="shrink-0 opacity-60">{{ tr('子任务进度') }}</dt>
            <dd class="text-right font-mono">{{ task.completed_jobs ?? 0 }} / {{ task.total_jobs }}</dd>
          </div>
        </dl>

        <div
          v-if="task.last_error"
          class="rounded-md px-2 py-1.5 text-[11px] break-words"
          :class="isFailed ? 'bg-error/10 text-error' : 'bg-warning/10 text-warning'"
        >
          <span v-if="isRetrying && task.attempts > 0" class="font-medium">
            {{ tr('第 {0} 次重试：', [task.attempts]) }}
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
