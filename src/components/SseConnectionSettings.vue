<script setup>
import HelpTooltip from '@/components/HelpTooltip.vue'
import { computed, onMounted, ref, useId, watch } from 'vue'
import { CircleX, SquarePen } from '@lucide/vue'
import { tr, uiText } from '../i18n/index.js'
import AppAlert from '@/components/AppAlert.vue'
import http from '@/utils/http'

const endpoint = '/api/config/runtime/sse'
const maximumConnections = 4294967295
const formFieldId = useId()
const emit = defineEmits(['dirty'])
const limits = ref({ per_session: '', per_instance: '' })
const usage = ref(null)
const saved = ref(null)
const revision = ref(0)
const loading = ref(true)
const saving = ref(false)
const editing = ref(false)
const loadFailed = ref(false)
const conflict = ref(false)
const alert = ref(null)

const dirty = computed(() => editing.value && saved.value !== null && (
  limits.value.per_session !== saved.value.per_session || limits.value.per_instance !== saved.value.per_instance
))
const validationError = computed(() => {
  const { per_session, per_instance } = limits.value
  if (![per_session, per_instance].every(value => Number.isInteger(value) && value >= 0 && value <= maximumConnections)) {
    return tr("SSE 连接上限必须是 0 到 4294967295 之间的整数")
  }
  if (per_instance > 0 && per_session > per_instance) return tr("每会话连接上限不能超过每实例连接总上限")
  return ''
})
const canSave = computed(() => dirty.value && !loading.value && !saving.value && !loadFailed.value
  && !conflict.value && !validationError.value)

watch(dirty, value => emit('dirty', value), { immediate: true })

function applyResponse(response) {
  const { data, success } = response.data || {}
  const value = data?.document
  if (!success || !Number.isInteger(data?.revision) || data.revision < 1
      || !Number.isInteger(value?.per_session) || !Number.isInteger(value?.per_instance)) {
    throw new Error('invalid SSE settings response')
  }
  const document = { per_session: value.per_session, per_instance: value.per_instance }
  usage.value = data.usage ?? null
  revision.value = data.revision
  saved.value = document
  limits.value = { ...document }
  conflict.value = false
  editing.value = false
}

function toggleEdit() {
  if (loading.value || saving.value || loadFailed.value || conflict.value) return
  if (editing.value) {
    if (saved.value) limits.value = { ...saved.value }
    editing.value = false
    return
  }
  editing.value = true
}

async function load() {
  loading.value = true
  loadFailed.value = false
  alert.value = null
  try {
    applyResponse(await http.get(endpoint))
  } catch {
    loadFailed.value = true
    alert.value = { type: 'error', title: tr("SSE 连接配置读取失败") }
  } finally {
    loading.value = false
  }
}

async function save() {
  if (!canSave.value) return !dirty.value
  saving.value = true
  alert.value = null
  try {
    applyResponse(await http.post(endpoint, {
      expectedRevision: revision.value,
      document: limits.value
    }))
    alert.value = { type: 'success', title: tr("SSE 连接上限已保存") }
    return true
  } catch (error) {
    conflict.value = error.response?.status === 409
    alert.value = {
      type: 'error',
      title: tr("SSE 连接配置保存失败"),
      description: uiText(error.response?.data?.message || '')
    }
    return false
  } finally {
    saving.value = false
  }
}

defineExpose({ save })
onMounted(load)
</script>

<template>
  <section :aria-labelledby="`${formFieldId}-heading`">
    <div class="mb-3 flex items-start justify-between gap-3">
      <div>
        <h4 :id="`${formFieldId}-heading`" class="text-sm font-semibold">{{ tr("SSE 连接限制") }}</h4>
        <p class="mt-1 text-xs opacity-60">{{ tr("同一次登录的标签页共用额度。0 表示该项不限，仅影响新连接。") }}</p>
        <p v-if="usage" class="mt-1 text-xs opacity-60">{{ tr('读取时本实例有 {0} 条连接，来自 {1} 个会话。', [usage.connections, usage.sessions]) }}</p>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <button v-if="!loading && !editing && !loadFailed" type="button" class="btn btn-ghost btn-sm" @click="load">{{ tr("刷新") }}</button>
        <button
          v-if="loadFailed || conflict"
          class="btn btn-sm btn-outline"
          type="button"
          :disabled="loading"
          @click="load"
        >{{ tr("重新加载") }}</button>
        <button
          v-else-if="!loading && saved"
          type="button"
          class="btn btn-ghost btn-sm"
          :disabled="saving"
          @click="toggleEdit"
        >
          <CircleX v-if="editing" :size="15" aria-hidden="true" />
          <SquarePen v-else :size="15" aria-hidden="true" />
          {{ tr(editing ? "取消编辑" : "编辑配置") }}
        </button>
      </div>
    </div>

    <AppAlert v-if="alert" :type="alert.type" :title="alert.title" :description="alert.description"
      :timeout="0" @close="alert = null" />
    <div v-if="loading" class="flex items-center gap-2 text-sm opacity-60">
      <span class="loading loading-spinner loading-xs"></span>{{ tr("加载中…") }}
    </div>
    <fieldset v-else-if="saved" :disabled="saving || loadFailed || conflict" class="grid grid-cols-1 gap-4 md:grid-cols-2">
      <div class="fieldset min-w-0 w-full">
        <label :for="`${formFieldId}-per-session`" class="fieldset-legend"><HelpTooltip :content="tr('同一登录会话可同时打开的实时事件连接数，多个标签页共享。')">{{ tr("每会话连接上限") }}</HelpTooltip></label>
        <input
          v-if="editing"
          :id="`${formFieldId}-per-session`"
          v-model.number="limits.per_session"
          type="number"
          min="0"
          :max="maximumConnections"
          step="1"
          class="input input-bordered w-full"
        />
        <div v-else :id="`${formFieldId}-per-session`" class="flex min-h-10 w-full items-center rounded-field bg-base-200 px-3 py-2 font-mono text-sm tabular-nums">{{ limits.per_session === 0 ? tr("不限（0）") : limits.per_session }}</div>
      </div>
      <div class="fieldset min-w-0 w-full">
        <label :for="`${formFieldId}-per-instance`" class="fieldset-legend"><HelpTooltip :content="tr('当前服务实例允许所有会话同时打开的实时事件连接总数。')">{{ tr("每实例连接总上限") }}</HelpTooltip></label>
        <input
          v-if="editing"
          :id="`${formFieldId}-per-instance`"
          v-model.number="limits.per_instance"
          type="number"
          min="0"
          :max="maximumConnections"
          step="1"
          class="input input-bordered w-full"
        />
        <div v-else :id="`${formFieldId}-per-instance`" class="flex min-h-10 w-full items-center rounded-field bg-base-200 px-3 py-2 font-mono text-sm tabular-nums">{{ limits.per_instance === 0 ? tr("不限（0）") : limits.per_instance }}</div>
      </div>
      <div v-if="editing" class="md:col-span-2">
        <button
          class="btn rounded-lg btn-neutral btn-sm"
          type="button"
          :disabled="!canSave"
          @click="save"
        >
          <span v-if="saving" class="loading loading-spinner loading-xs"></span>
          {{ saving ? tr("保存中") : tr("保存配置") }}
        </button>
      </div>
    </fieldset>
    <p v-if="saved && limits.per_instance === 0" class="mt-2 text-xs text-warning">{{ tr('实例不限连接数时，请关注数据库负载、内存和文件描述符余量。') }}</p>
    <p v-if="dirty && validationError" class="mt-2 text-sm text-error" role="status">{{ validationError }}</p>
  </section>
</template>
