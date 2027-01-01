<script setup>
import { tr } from '../i18n/index.js'

import { formatDateTime as formatSystemDateTime } from '../i18n/time.js'
import { computed, onMounted, reactive, ref, useId } from 'vue'
import { useRoute } from 'vue-router'
import AppAlert from '@/components/AppAlert.vue'
import ConfigCheckPanel from '@/components/ConfigCheckPanel.vue'
import EmptyState from '@/components/EmptyState.vue'
import ConfirmDialog from '@/components/ConfirmDialog.vue'
import HelpTooltip from '@/components/HelpTooltip.vue'
import { useUnsavedChanges } from '@/composables/useUnsavedChanges'
import http from '@/utils/http'

const formFieldId = useId()
const route = useRoute()
const scannerId = computed(() => String(route.params.id || ''))
const loading = ref(true)
const saving = ref(false)
const loadFailed = ref(false)
const revision = ref(0)
const appliedRevision = ref(null)
const scannerName = ref('')
const configStatus = ref(null)
const configError = ref(null)
const reportedAt = ref(null)
const localConfigCheck = ref(null)
const changeReason = ref('')
const alerts = ref([])
const savedDocument = ref(null)
const dnsRecordTypes = ['A', 'AAAA', 'CNAME', 'NS', 'MX', 'PTR', 'SRV', 'TXT', 'CAA', 'SOA', 'SVCB', 'HTTPS']
const nucleiSeverities = ['info', 'low', 'medium', 'high', 'critical']

const serviceDetectionStrategies = [
  {
    value: 'adaptive',
    recommended: true,
    get title() { return tr('自适应（adaptive）') },
    get description() { return tr('首轮结合端口线索、Banner、TLS 与 HTTP(S)，未确认端点按优先级逐轮回退探测；确认服务后提前停止，不受每端点最大探针数限制。') },
  },
  {
    value: 'standard',
    recommended: false,
    get title() { return tr('标准端口映射（standard）') },
    get description() { return tr('仅按默认端口映射执行应用握手（HTTPS 端口附加 DoH），探测数受每端点最大探针数限制，连接开销最低。') },
  },
  {
    value: 'exhaustive',
    recommended: false,
    get title() { return tr('全量穷举（exhaustive）') },
    get description() { return tr('批量执行全部自动候选协议探测，不受每端点最大探针数限制，耗时与连接开销最高。') },
  },
]

const nucleiNumericFields = [
  { key: 'rate_limit', get label() { return tr('速率限制') }, min: 1, max: 10000 },
  { key: 'bulk_size', get label() { return tr('批大小') }, min: 1, max: 1000 },
  { key: 'concurrency', get label() { return tr('并发数') }, min: 1, max: 1000 },
  { key: 'timeout_seconds', get label() { return tr('超时（秒）') }, min: 1, max: 300 },
  { key: 'retries', get label() { return tr('重试次数') }, min: 0, max: 10 },
  { key: 'max_runtime_seconds', get label() { return tr('最长运行（秒）') }, min: 10, max: 86400 },
  { key: 'max_findings', get label() { return tr('最大结果数') }, min: 1, max: 100000 },
  { key: 'max_result_bytes', get label() { return tr('单结果上限（字节）') }, min: 4096, max: 1048576 },
]

const defaultJarm = { enabled: true, concurrency: 4, probe_timeout_seconds: 3, max_stage_seconds: 60 }
const defaultC2Probe = { enabled: true, concurrency: 0, probe_timeout_seconds: 3, max_stage_seconds: 0, probes: [] }

const form = reactive({
  masscan: { rate: 10000 },
  service_detection: {
    enabled: true,
    strategy: 'adaptive',
    max_probes_per_endpoint: 50,
    confidence_threshold: 80,
    senders: 200,
    server_rate_limit: 20,
    connect_timeout_seconds: 5,
    target_timeout_seconds: 10,
    max_result_bytes: 65536,
    jarm: { ...defaultJarm },
    c2_probe: { ...defaultC2Probe, probes: [] },
    web_content: {
      enabled: true,
      concurrency: 16,
      fetch_timeout_seconds: 10,
      max_redirects: 3,
      max_stage_seconds: 120,
      max_favicon_bytes: 65536,
      max_js_files: 10,
      max_js_bytes: 524288,
      max_body_bytes: 262144,
      user_agent: null,
    },
  },
  dns: { enabled: true, record_types: [...dnsRecordTypes], query_timeout_seconds: 5 },
  nuclei: {
    enabled: false,
    port_fallback: true,
    severities: ['medium', 'high', 'critical'],
    rate_limit: 20,
    bulk_size: 5,
    concurrency: 5,
    timeout_seconds: 10,
    retries: 1,
    max_runtime_seconds: 1800,
    max_findings: 10000,
    max_result_bytes: 262144,
  },
})

function clone(value) {
  return JSON.parse(JSON.stringify(value))
}

function documentValue() {
  return clone(form)
}

const isDirty = computed(() => savedDocument.value && JSON.stringify(documentValue()) !== JSON.stringify(savedDocument.value))

function applyData(data) {
  Object.assign(form.masscan, data.document.masscan)
  // 嵌套配置单独合并；旧文档缺省 JARM / C2 探测时恢复默认值。
  const { web_content: webContent, jarm, c2_probe: c2Probe, ...serviceRest } = data.document.service_detection
  Object.assign(form.service_detection, serviceRest)
  if (webContent) Object.assign(form.service_detection.web_content, webContent)
  Object.assign(form.service_detection.jarm, defaultJarm, jarm || {})
  Object.assign(form.service_detection.c2_probe, defaultC2Probe, c2Probe || {}, {
    probes: Array.isArray(c2Probe?.probes) ? [...c2Probe.probes] : [],
  })
  Object.assign(form.dns, data.document.dns)
  Object.assign(form.nuclei, data.document.nuclei)
  revision.value = data.revision
  appliedRevision.value = data.applied_revision ?? null
  scannerName.value = data.scanner_name || ''
  configStatus.value = data.status || null
  configError.value = data.error || null
  reportedAt.value = data.reported_at || null
  localConfigCheck.value = data.local_config_check || null
  savedDocument.value = documentValue()
}

function pushAlert(type, title, description = '') {
  alerts.value.unshift({ id: crypto.randomUUID(), type, title, description, timeout: 7000 })
}

function closeAlert(id) {
  alerts.value = alerts.value.filter((item) => item.id !== id)
}

async function loadConfiguration({ silent = false } = {}) {
  if (!silent) loading.value = true
  try {
    const response = await http.get(`/api/scanner/${scannerId.value}/configuration`)
    const data = response.data?.data
    if (response.data?.success !== true || !data?.document) throw new Error('invalid configuration response')
    applyData(data)
    loadFailed.value = false
  } catch (error) {
    console.error('load scanner configuration failed', error)
    loadFailed.value = true
    if (!silent) pushAlert('error', tr('配置加载失败'), error.response?.data?.message || tr('请稍后重试。'))
  } finally {
    loading.value = false
  }
}

function validateIntegerField(value, min, max, label) {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    return tr('{0} 必须是 {1}～{2} 之间的整数。', [label, min, max])
  }
  return ''
}

function validateConfigurationDocument() {
  const sd = form.service_detection
  const checks = [
    [form.masscan.rate, 1, 2147483647, tr('发包速率')],
    [sd.max_probes_per_endpoint, 1, 50, tr('每端点最大探针数')],
    [sd.confidence_threshold, 1, 100, tr('置信度阈值')],
    [sd.max_result_bytes, 1024, 1048576, tr('单结果上限（字节）')],
    [sd.senders, 1, 10000, tr('并发发送协程')],
    [sd.server_rate_limit, 1, 10000, tr('单目标连接速率')],
    [sd.connect_timeout_seconds, 1, 60, tr('连接超时（秒）')],
    [sd.target_timeout_seconds, 1, 300, tr('目标超时（秒）')],
    [sd.jarm.concurrency, 1, 32, tr('JARM 并发端点上限')],
    [sd.jarm.probe_timeout_seconds, 1, 30, tr('JARM 单次握手超时（秒）')],
    [sd.jarm.max_stage_seconds, 1, 3600, tr('JARM 块级总预算（秒）')],
    [sd.c2_probe.concurrency, 0, 1024, tr('并发端点上限（0 为不限制）')],
    [sd.c2_probe.probe_timeout_seconds, 1, 15, tr('单次探测超时（秒）')],
    [sd.c2_probe.max_stage_seconds, 0, 86400, tr('块级总预算（秒，0 为不限制）')],
    [form.dns.query_timeout_seconds, 1, 60, tr('DNS 查询超时（秒）')],
  ]
  for (const [value, min, max, label] of checks) {
    const message = validateIntegerField(value, min, max, label)
    if (message) return message
  }
  if (sd.target_timeout_seconds < sd.connect_timeout_seconds) {
    return tr('目标超时不能小于连接超时。')
  }
  for (const field of nucleiNumericFields) {
    const message = validateIntegerField(form.nuclei[field.key], field.min, field.max, field.label)
    if (message) return message
  }
  return ''
}

async function saveConfiguration() {
  if (saving.value || !isDirty.value) return true
  const validationError = validateConfigurationDocument()
  if (validationError) {
    pushAlert('error', tr('配置校验未通过'), validationError)
    return false
  }
  saving.value = true
  try {
    const response = await http.put(`/api/scanner/${scannerId.value}/configuration`, {
      expectedRevision: revision.value,
      document: documentValue(),
      changeReason: changeReason.value.trim(),
    })
    const data = response.data?.data
    if (response.data?.success !== true || !data?.document) throw new Error('invalid configuration response')
    revision.value = data.revision
    savedDocument.value = documentValue()
    changeReason.value = ''
    pushAlert('success', tr('配置已发布'), tr('版本 #{0} 将通过下一次心跳通知扫描器。', [data.revision]))
    await loadConfiguration({ silent: true })
    return true
  } catch (error) {
    if (error.response?.status === 409) {
      pushAlert('warning', tr('配置已被其他管理员更新'), tr('已重新加载服务端最新版本，请确认后再次发布。'))
      await loadConfiguration({ silent: true })
    } else {
      pushAlert('error', tr('配置发布失败'), error.response?.data?.message || tr('请检查输入后重试。'))
    }
    return false
  } finally {
    saving.value = false
  }
}

const statusView = computed(() => {
  if (configStatus.value === 'rejected') return { get text() { return tr('应用失败') }, class: 'badge-error' }
  if (configStatus.value === 'staged') return { get text() { return tr('等待任务边界') }, class: 'badge-warning' }
  if (appliedRevision.value === revision.value) return { get text() { return tr('已同步') }, class: 'badge-success' }
  if (appliedRevision.value == null) return { get text() { return tr('等待首次确认') }, class: 'badge-ghost' }
  return { get text() { return tr('等待下发') }, class: 'badge-warning' }
})

const configStatusLabel = computed(() => {
  if (configStatus.value === 'applied') return tr('已应用')
  if (configStatus.value === 'staged') return tr('已暂存')
  if (configStatus.value === 'rejected') return tr('已拒绝')
  return configStatus.value || '-'
})

function formatDate(value) {
  if (!value) return '-'
  return formatSystemDateTime(new Date(value))
}

function toggleList(list, value, checked) {
  const index = list.indexOf(value)
  if (checked && index < 0) list.push(value)
  if (!checked && index >= 0) list.splice(index, 1)
}

function selectAllDnsRecordTypes() {
  form.dns.record_types.splice(0, form.dns.record_types.length, ...dnsRecordTypes)
}

function clearDnsRecordTypes() {
  form.dns.record_types.splice(0, form.dns.record_types.length)
}

const confirmDialog = ref(null)
useUnsavedChanges(isDirty, saveConfiguration, confirmDialog)
onMounted(loadConfiguration)
</script>

<template>
  <div class="page-shell">
    <ConfirmDialog ref="confirmDialog" />
    <div class="pointer-events-none fixed right-4 top-20 z-50 flex w-[calc(100vw-2rem)] flex-col items-end gap-2 sm:w-auto">
      <AppAlert v-for="alert in alerts" :key="alert.id" class="pointer-events-auto" v-bind="alert" @close="closeAlert(alert.id)" />
    </div>

    <div class="mb-4 flex flex-col items-start justify-between gap-3 sm:flex-row sm:items-center">
      <div class="min-w-0">
        <h1 class="page-title">{{ scannerName || tr('扫描器') }} {{ tr('· 扫描配置') }}</h1>
        <p class="mt-1 break-all font-mono text-xs opacity-65">ID：{{ scannerId }}</p>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <span v-if="isDirty" class="badge badge-warning badge-soft">{{ tr('有未发布修改') }}</span>
        <button v-if="isDirty" type="button" class="btn btn-ghost btn-sm" :disabled="saving" @click="loadConfiguration()">{{ tr('放弃修改') }}</button>
        <button v-if="isDirty" type="button" class="btn btn-neutral btn-sm" :disabled="saving" @click="saveConfiguration">
          <span v-if="saving" class="loading loading-spinner loading-xs"></span>
          {{ tr('发布配置') }}
        </button>
        <router-link :to="{ name: 'scanner-detail', params: { id: scannerId } }" class="btn btn-ghost btn-sm">{{ tr('返回扫描器详情') }}</router-link>
      </div>
    </div>

    <div v-if="loading" class="grid min-h-80 place-items-center rounded-lg bg-base-200/60"><span class="loading loading-spinner loading-md"></span></div>
    <EmptyState v-else-if="loadFailed" type="error" :title="tr('扫描器配置加载失败')" :message="tr('无法从服务端读取配置，请稍后重试。')" />

    <div v-else class="space-y-5">
      <section class="card bg-base-100 card-border border-base-300 p-4">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 class="font-semibold">{{ tr('下发状态') }}</h3>
            <p class="mt-1 text-xs opacity-60">{{ tr('扫描任务启动后固定使用当时的配置快照，新配置会在任务边界生效。') }}</p>
          </div>
          <span class="badge" :class="statusView.class">{{ statusView.text }}</span>
        </div>
        <div class="mt-4 grid gap-3 text-sm sm:grid-cols-2 xl:grid-cols-4">
          <div class="rounded-lg bg-base-200/60 p-3">
            <span class="text-xs opacity-65">{{ tr('服务端版本') }}</span>
            <div class="mt-1 font-medium tabular-nums">#{{ revision }}</div>
          </div>
          <div class="rounded-lg bg-base-200/60 p-3">
            <span class="text-xs opacity-65">{{ tr('已应用版本') }}</span>
            <div class="mt-1 font-medium tabular-nums">{{ appliedRevision == null ? '-' : `#${appliedRevision}` }}</div>
          </div>
          <div class="rounded-lg bg-base-200/60 p-3">
            <span class="text-xs opacity-65">{{ tr('扫描端状态') }}</span>
            <div class="mt-1 font-medium">{{ configStatusLabel }}</div>
          </div>
          <div class="rounded-lg bg-base-200/60 p-3">
            <span class="text-xs opacity-65">{{ tr('最后回报') }}</span>
            <div class="mt-1 font-medium tabular-nums">{{ formatDate(reportedAt) }}</div>
          </div>
        </div>
        <div v-if="configError" role="alert" class="alert alert-error mt-3"><span class="break-all">{{ configError }}</span></div>
      </section>

      <ConfigCheckPanel :report="localConfigCheck" :title="tr('扫描器本地配置检查')" />

      <section class="card bg-base-100 card-border border-base-300 p-4">
        <h3 class="font-semibold">{{ tr('端口扫描') }}</h3>
        <p class="mt-1 text-xs opacity-60">{{ tr('实际速率仍受扫描节点本地安全上限约束。') }}</p>
        <fieldset class="fieldset mt-4 min-w-0 w-full max-w-sm">
          <legend class="fieldset-legend"><label :for="`${formFieldId}-1`">{{ tr('Masscan 发包速率') }}</label></legend>
          <input :id="`${formFieldId}-1`" v-model.number="form.masscan.rate" type="number" min="1" class="input w-full" />
          <p class="label text-xs opacity-60">{{ tr('单位：包/秒（pps）') }}</p>
        </fieldset>
      </section>

      <section class="card bg-base-100 card-border border-base-300 p-4">
        <div class="flex items-start justify-between gap-3">
          <div>
            <div class="flex flex-wrap items-center gap-2">
              <h3 class="font-semibold">{{ tr('服务识别') }}</h3>
              <span class="badge badge-sm" :class="form.service_detection.enabled ? 'badge-success badge-soft' : 'badge-ghost'">
                {{ form.service_detection.enabled ? tr('已启用') : tr('已停用') }}
              </span>
            </div>
            <p class="mt-1 text-xs opacity-60">{{ tr('远程开启不能突破节点本地的服务识别授权。关闭后该节点不再领取需要服务识别的任务。') }}</p>
          </div>
          <input v-model="form.service_detection.enabled" type="checkbox" class="toggle" :aria-label="tr('服务识别')" />
        </div>

        <fieldset
          :disabled="!form.service_detection.enabled"
          class="mt-4 min-w-0 space-y-5 border-0 p-0 transition-opacity"
          :class="{ 'opacity-50': !form.service_detection.enabled }"
        >
          <div>
            <div class="mb-2 text-xs font-medium opacity-75">{{ tr('服务识别策略') }}</div>
            <div class="grid gap-3 lg:grid-cols-3">
              <label
                v-for="item in serviceDetectionStrategies"
                :key="item.value"
                class="flex cursor-pointer items-start gap-3 rounded-lg border border-base-300 bg-base-200/40 p-3.5 transition-colors"
                :class="form.service_detection.strategy === item.value ? 'border-base-content/60 bg-base-content/5' : 'hover:border-base-content/30'"
              >
                <input
                  v-model="form.service_detection.strategy"
                  class="radio radio-sm mt-0.5 shrink-0"
                  type="radio"
                  :name="`${formFieldId}-strategy`"
                  :value="item.value"
                />
                <span class="min-w-0">
                  <span class="flex flex-wrap items-center gap-1.5 font-medium text-sm">
                    <span>{{ item.title }}</span>
                    <span v-if="item.recommended" class="badge badge-primary badge-soft badge-xs">{{ tr('推荐') }}</span>
                  </span>
                  <span class="mt-1 block text-xs leading-5 opacity-65">{{ item.description }}</span>
                </span>
              </label>
            </div>
          </div>

          <div>
            <div class="mb-2 text-xs font-medium opacity-75">{{ tr('识别与探测预算') }}</div>
            <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <fieldset class="fieldset min-w-0 w-full">
                <legend class="fieldset-legend">
                  <HelpTooltip :content="tr('仅对 standard 策略和显式协议清单（required_services）任务生效，并作为节点能力上限上报；adaptive 与 exhaustive 策略不受此值限制。')">
                    <label :for="`${formFieldId}-3`">{{ tr('每端点最大探针数') }}</label>
                  </HelpTooltip>
                </legend>
                <input :id="`${formFieldId}-3`" v-model.number="form.service_detection.max_probes_per_endpoint" type="number" min="1" max="50" class="input w-full" />
                <p class="label whitespace-normal text-xs leading-4 opacity-65">
                  {{ form.service_detection.strategy === 'standard'
                    ? tr('当前 standard 策略受此上限约束（1～50）。')
                    : tr('当前策略不受此上限限制；仅约束 standard 及显式协议清单任务。') }}
                </p>
              </fieldset>
              <fieldset class="fieldset min-w-0 w-full">
                <legend class="fieldset-legend"><label :for="`${formFieldId}-4`">{{ tr('置信度阈值') }}</label></legend>
                <input :id="`${formFieldId}-4`" v-model.number="form.service_detection.confidence_threshold" type="number" min="1" max="100" class="input w-full" />
                <p class="label whitespace-normal text-xs leading-4 opacity-65">{{ tr('达到该分值才写入最终识别服务（1～100）。') }}</p>
              </fieldset>
              <fieldset class="fieldset min-w-0 w-full">
                <legend class="fieldset-legend"><label :for="`${formFieldId}-9`">{{ tr('单结果上限（字节）') }}</label></legend>
                <input :id="`${formFieldId}-9`" v-model.number="form.service_detection.max_result_bytes" type="number" min="1024" max="1048576" class="input w-full" />
                <p class="label whitespace-normal text-xs leading-4 opacity-65">{{ tr('超出时自动保留摘要字段，避免超大握手包。') }}</p>
              </fieldset>
            </div>
          </div>

          <div>
            <div class="mb-2 text-xs font-medium opacity-75">{{ tr('并发与超时控制') }}</div>
            <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <fieldset class="fieldset min-w-0 w-full">
                <legend class="fieldset-legend"><label :for="`${formFieldId}-5`">{{ tr('并发发送协程') }}</label></legend>
                <input :id="`${formFieldId}-5`" v-model.number="form.service_detection.senders" type="number" min="1" max="10000" class="input w-full" />
              </fieldset>
              <fieldset class="fieldset min-w-0 w-full">
                <legend class="fieldset-legend"><label :for="`${formFieldId}-6`">{{ tr('单目标连接速率') }}</label></legend>
                <input :id="`${formFieldId}-6`" v-model.number="form.service_detection.server_rate_limit" type="number" min="1" max="10000" class="input w-full" />
              </fieldset>
              <fieldset class="fieldset min-w-0 w-full">
                <legend class="fieldset-legend"><label :for="`${formFieldId}-7`">{{ tr('连接超时（秒）') }}</label></legend>
                <input :id="`${formFieldId}-7`" v-model.number="form.service_detection.connect_timeout_seconds" type="number" min="1" max="60" class="input w-full" />
              </fieldset>
              <fieldset class="fieldset min-w-0 w-full">
                <legend class="fieldset-legend"><label :for="`${formFieldId}-8`">{{ tr('目标超时（秒）') }}</label></legend>
                <input :id="`${formFieldId}-8`" v-model.number="form.service_detection.target_timeout_seconds" type="number" min="1" max="300" class="input w-full" />
              </fieldset>
            </div>
          </div>
        </fieldset>
      </section>

      <section class="card bg-base-100 card-border border-base-300 p-4">
        <div class="flex items-start justify-between gap-3">
          <div>
            <div class="flex flex-wrap items-center gap-2">
              <h3 class="font-semibold">{{ tr('JARM 主动采集') }}</h3>
              <span class="badge badge-sm" :class="form.service_detection.jarm.enabled ? 'badge-success badge-soft' : 'badge-ghost'">
                {{ form.service_detection.jarm.enabled ? tr('已启用') : tr('已停用') }}
              </span>
              <span v-if="!form.service_detection.enabled" class="badge badge-ghost badge-sm">{{ tr('服务识别关闭时不生效') }}</span>
            </div>
            <p class="mt-1 text-xs opacity-60">{{ tr('默认启用。仅对已有 TLS 握手证据的 TCP 端点最多额外建立 10 次连接，受单目标连接速率和任务预算约束。节点本地或此处均可关闭。') }}</p>
          </div>
          <input v-model="form.service_detection.jarm.enabled" type="checkbox" class="toggle" :aria-label="tr('JARM 主动采集')" />
        </div>
        <fieldset
          :disabled="!form.service_detection.jarm.enabled"
          class="mt-4 grid min-w-0 gap-4 border-0 p-0 transition-opacity sm:grid-cols-3"
          :class="{ 'opacity-50': !form.service_detection.jarm.enabled }"
        >
          <fieldset class="fieldset min-w-0 w-full"><legend class="fieldset-legend"><label :for="`${formFieldId}-jarm-concurrency`">{{ tr('并发端点上限') }}</label></legend><input :id="`${formFieldId}-jarm-concurrency`" v-model.number="form.service_detection.jarm.concurrency" type="number" min="1" max="32" class="input w-full" /></fieldset>
          <fieldset class="fieldset min-w-0 w-full"><legend class="fieldset-legend"><label :for="`${formFieldId}-jarm-timeout`">{{ tr('单次握手超时（秒）') }}</label></legend><input :id="`${formFieldId}-jarm-timeout`" v-model.number="form.service_detection.jarm.probe_timeout_seconds" type="number" min="1" max="30" class="input w-full" /></fieldset>
          <fieldset class="fieldset min-w-0 w-full"><legend class="fieldset-legend"><label :for="`${formFieldId}-jarm-budget`">{{ tr('块级总预算（秒）') }}</label></legend><input :id="`${formFieldId}-jarm-budget`" v-model.number="form.service_detection.jarm.max_stage_seconds" type="number" min="1" max="3600" class="input w-full" /></fieldset>
        </fieldset>
      </section>

      <section class="card bg-base-100 card-border border-base-300 p-4">
        <div class="flex items-start justify-between gap-3">
          <div>
            <div class="flex flex-wrap items-center gap-2">
              <h3 class="font-semibold">{{ tr('C2 专项主动探测（只读）') }}</h3>
              <span class="badge badge-sm" :class="form.service_detection.c2_probe.enabled ? 'badge-success badge-soft' : 'badge-ghost'">
                {{ form.service_detection.c2_probe.enabled ? tr('已启用') : tr('已停用') }}
              </span>
              <span v-if="!form.service_detection.enabled" class="badge badge-ghost badge-sm">{{ tr('服务识别关闭时不生效') }}</span>
            </div>
            <p class="mt-1 text-xs opacity-60">{{ tr('默认开启，由服务端集中统一下发，无需修改扫描器本地配置。仅对命中前置 TLS/HTTP 特征的端点执行最小只读探测（Havoc WS / CS 404 头序 / Sliver mTLS），不发送认证或上线载荷；并发上限与块级预算填 0 表示不限制。') }}</p>
          </div>
          <input v-model="form.service_detection.c2_probe.enabled" type="checkbox" class="toggle" :aria-label="tr('C2 专项主动探测（只读）')" />
        </div>
        <fieldset
          :disabled="!form.service_detection.c2_probe.enabled"
          class="mt-4 grid min-w-0 gap-4 border-0 p-0 transition-opacity sm:grid-cols-3"
          :class="{ 'opacity-50': !form.service_detection.c2_probe.enabled }"
        >
          <fieldset class="fieldset min-w-0 w-full"><legend class="fieldset-legend"><label :for="`${formFieldId}-c2-concurrency`">{{ tr('并发端点上限（0 为不限制）') }}</label></legend><input :id="`${formFieldId}-c2-concurrency`" v-model.number="form.service_detection.c2_probe.concurrency" type="number" min="0" max="1024" class="input w-full" /></fieldset>
          <fieldset class="fieldset min-w-0 w-full"><legend class="fieldset-legend"><label :for="`${formFieldId}-c2-timeout`">{{ tr('单次探测超时（秒）') }}</label></legend><input :id="`${formFieldId}-c2-timeout`" v-model.number="form.service_detection.c2_probe.probe_timeout_seconds" type="number" min="1" max="15" class="input w-full" /></fieldset>
          <fieldset class="fieldset min-w-0 w-full"><legend class="fieldset-legend"><label :for="`${formFieldId}-c2-budget`">{{ tr('块级总预算（秒，0 为不限制）') }}</label></legend><input :id="`${formFieldId}-c2-budget`" v-model.number="form.service_detection.c2_probe.max_stage_seconds" type="number" min="0" max="86400" class="input w-full" /></fieldset>
        </fieldset>
      </section>

      <section class="card bg-base-100 card-border border-base-300 p-4">
        <div class="flex items-start justify-between gap-3">
          <div>
            <div class="flex flex-wrap items-center gap-2">
              <h3 class="font-semibold">{{ tr('网页内容抓取（favicon / JS / 正文）') }}</h3>
              <span class="badge badge-sm" :class="form.service_detection.web_content.enabled ? 'badge-success badge-soft' : 'badge-ghost'">
                {{ form.service_detection.web_content.enabled ? tr('已启用') : tr('已停用') }}
              </span>
              <span v-if="!form.service_detection.enabled" class="badge badge-ghost badge-sm">{{ tr('服务识别关闭时不生效') }}</span>
            </div>
            <p class="mt-1 text-xs opacity-60">{{ tr('对识别为 http/https 的端点并发异步抓取 favicon、外部 JS 路径与哈希，并在重定向/空正文时补抓落地页。默认开启；抓取失败不影响扫描结果。也可用服务器 CLI scanner-config set-web-content 管理。') }}</p>
          </div>
          <input v-model="form.service_detection.web_content.enabled" type="checkbox" class="toggle" :aria-label="tr('网页内容抓取（favicon / JS / 正文）')" />
        </div>
        <fieldset
          :disabled="!form.service_detection.web_content.enabled"
          class="mt-4 grid min-w-0 gap-4 border-0 p-0 transition-opacity sm:grid-cols-2 lg:grid-cols-3"
          :class="{ 'opacity-50': !form.service_detection.web_content.enabled }"
        >
          <fieldset class="fieldset min-w-0 w-full"><legend class="fieldset-legend"><label :for="`${formFieldId}-10`">{{ tr('并发抓取上限') }}</label></legend><input :id="`${formFieldId}-10`" v-model.number="form.service_detection.web_content.concurrency" type="number" min="1" max="256" class="input w-full" /></fieldset>
          <fieldset class="fieldset min-w-0 w-full"><legend class="fieldset-legend"><label :for="`${formFieldId}-11`">{{ tr('单请求超时（秒）') }}</label></legend><input :id="`${formFieldId}-11`" v-model.number="form.service_detection.web_content.fetch_timeout_seconds" type="number" min="1" max="120" class="input w-full" /></fieldset>
          <fieldset class="fieldset min-w-0 w-full"><legend class="fieldset-legend"><label :for="`${formFieldId}-12`">{{ tr('重定向上限') }}</label></legend><input :id="`${formFieldId}-12`" v-model.number="form.service_detection.web_content.max_redirects" type="number" min="0" max="10" class="input w-full" /></fieldset>
          <fieldset class="fieldset min-w-0 w-full"><legend class="fieldset-legend"><label :for="`${formFieldId}-13`">{{ tr('块级总预算（秒）') }}</label></legend><input :id="`${formFieldId}-13`" v-model.number="form.service_detection.web_content.max_stage_seconds" type="number" min="1" max="3600" class="input w-full" /></fieldset>
          <fieldset class="fieldset min-w-0 w-full"><legend class="fieldset-legend"><label :for="`${formFieldId}-14`">{{ tr('favicon 上限（字节）') }}</label></legend><input :id="`${formFieldId}-14`" v-model.number="form.service_detection.web_content.max_favicon_bytes" type="number" min="1024" max="1048576" class="input w-full" /></fieldset>
          <fieldset class="fieldset min-w-0 w-full"><legend class="fieldset-legend"><label :for="`${formFieldId}-15`">{{ tr('每页 JS 抓取上限') }}</label></legend><input :id="`${formFieldId}-15`" v-model.number="form.service_detection.web_content.max_js_files" type="number" min="0" max="64" class="input w-full" /></fieldset>
          <fieldset class="fieldset min-w-0 w-full"><legend class="fieldset-legend"><label :for="`${formFieldId}-16`">{{ tr('单 JS 上限（字节）') }}</label></legend><input :id="`${formFieldId}-16`" v-model.number="form.service_detection.web_content.max_js_bytes" type="number" min="1024" max="4194304" class="input w-full" /></fieldset>
          <fieldset class="fieldset min-w-0 w-full"><legend class="fieldset-legend"><label :for="`${formFieldId}-17`">{{ tr('落地页正文上限（字节）') }}</label></legend><input :id="`${formFieldId}-17`" v-model.number="form.service_detection.web_content.max_body_bytes" type="number" min="1024" max="1048576" class="input w-full" /></fieldset>
          <fieldset class="fieldset min-w-0 w-full"><legend class="fieldset-legend"><label :for="`${formFieldId}-18`">{{ tr('抓取 User-Agent（留空用默认）') }}</label></legend><input :id="`${formFieldId}-18`" :value="form.service_detection.web_content.user_agent || ''" type="text" maxlength="256" class="input w-full" :placeholder="tr('留空使用扫描器默认 User-Agent')" @input="form.service_detection.web_content.user_agent = $event.target.value || null" /></fieldset>
        </fieldset>
      </section>

      <section class="grid gap-5 xl:grid-cols-2">
        <div class="card bg-base-100 card-border border-base-300 p-4">
          <div class="flex items-start justify-between gap-3">
            <div>
              <div class="flex flex-wrap items-center gap-2">
                <h3 class="font-semibold">{{ tr('DNS 查询') }}</h3>
                <span class="badge badge-sm" :class="form.dns.enabled ? 'badge-success badge-soft' : 'badge-ghost'">
                  {{ form.dns.enabled ? tr('已启用') : tr('已停用') }}
                </span>
              </div>
              <p class="mt-1 text-xs opacity-60">{{ tr('远程开启不能突破节点本地的 DNS 授权。关闭后该节点不再领取 DNS 任务。') }}</p>
            </div>
            <input v-model="form.dns.enabled" type="checkbox" class="toggle" :aria-label="tr('DNS 查询')" />
          </div>
          <fieldset
            :disabled="!form.dns.enabled"
            class="mt-4 min-w-0 space-y-4 border-0 p-0 transition-opacity"
            :class="{ 'opacity-50': !form.dns.enabled }"
          >
            <fieldset class="fieldset min-w-0 w-full">
              <div class="mb-2 flex items-center justify-between gap-2">
                <legend class="fieldset-legend p-0">{{ tr('记录类型') }} <span class="font-normal opacity-60">({{ form.dns.record_types.length }}/{{ dnsRecordTypes.length }})</span></legend>
                <div class="flex items-center gap-1">
                  <button type="button" class="btn btn-ghost btn-xs" @click="selectAllDnsRecordTypes">{{ tr('全选') }}</button>
                  <button type="button" class="btn btn-ghost btn-xs" @click="clearDnsRecordTypes">{{ tr('清空') }}</button>
                </div>
              </div>
              <div class="flex flex-wrap gap-2">
                <label
                  v-for="type in dnsRecordTypes"
                  :key="type"
                  class="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-base-300 bg-base-200/40 px-2.5 py-1.5 text-xs font-medium transition-colors"
                  :class="form.dns.record_types.includes(type) ? 'border-base-content/50 bg-base-content/5' : ''"
                >
                  <input type="checkbox" class="checkbox checkbox-xs" :checked="form.dns.record_types.includes(type)" @change="toggleList(form.dns.record_types, type, $event.target.checked)" />
                  <span>{{ type }}</span>
                </label>
              </div>
            </fieldset>
            <fieldset class="fieldset min-w-0 w-full">
              <legend class="fieldset-legend"><label :for="`${formFieldId}-dns-timeout`">{{ tr('查询超时（秒）') }}</label></legend>
              <input :id="`${formFieldId}-dns-timeout`" v-model.number="form.dns.query_timeout_seconds" type="number" min="1" max="60" class="input w-full" />
            </fieldset>
          </fieldset>
        </div>

        <div class="card bg-base-100 card-border border-base-300 p-4">
          <div class="flex items-start justify-between gap-3">
            <div>
              <div class="flex flex-wrap items-center gap-2">
                <h3 class="font-semibold">{{ tr('漏洞扫描（Nuclei）') }}</h3>
                <span class="badge badge-sm" :class="form.nuclei.enabled ? 'badge-success badge-soft' : 'badge-ghost'">
                  {{ form.nuclei.enabled ? tr('已启用') : tr('已停用') }}
                </span>
              </div>
              <p class="mt-1 text-xs opacity-60">{{ tr('本机未授权时远程开启不会生效。关闭后该节点不再领取漏洞扫描任务。') }}</p>
            </div>
            <input v-model="form.nuclei.enabled" type="checkbox" class="toggle" :aria-label="tr('漏洞扫描（Nuclei）')" />
          </div>
          <fieldset
            :disabled="!form.nuclei.enabled"
            class="mt-4 min-w-0 space-y-4 border-0 p-0 transition-opacity"
            :class="{ 'opacity-50': !form.nuclei.enabled }"
          >
            <label class="inline-flex cursor-pointer items-center gap-2 text-sm">
              <input v-model="form.nuclei.port_fallback" type="checkbox" class="checkbox checkbox-sm" />
              <span>{{ tr('未知服务按端口回退选择模板') }}</span>
            </label>
            <fieldset class="fieldset min-w-0 w-full">
              <legend class="fieldset-legend">{{ tr('严重级别') }}</legend>
              <div class="flex flex-wrap gap-2">
                <label
                  v-for="severity in nucleiSeverities"
                  :key="severity"
                  class="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-base-300 bg-base-200/40 px-2.5 py-1.5 text-xs font-medium transition-colors"
                  :class="form.nuclei.severities.includes(severity) ? 'border-base-content/50 bg-base-content/5' : ''"
                >
                  <input type="checkbox" class="checkbox checkbox-xs" :checked="form.nuclei.severities.includes(severity)" @change="toggleList(form.nuclei.severities, severity, $event.target.checked)" />
                  <span>{{ severity }}</span>
                </label>
              </div>
            </fieldset>
            <div class="grid gap-4 sm:grid-cols-2">
              <fieldset v-for="field in nucleiNumericFields" :key="field.key" class="fieldset min-w-0 w-full">
                <legend class="fieldset-legend"><label :for="`${formFieldId}-nuclei-${field.key}`">{{ field.label }}</label></legend>
                <input :id="`${formFieldId}-nuclei-${field.key}`" v-model.number="form.nuclei[field.key]" type="number" :min="field.min" :max="field.max" class="input w-full" />
              </fieldset>
            </div>
          </fieldset>
        </div>
      </section>

      <section class="card bg-base-100 card-border border-base-300 p-4">
        <fieldset class="fieldset min-w-0 w-full">
          <legend class="fieldset-legend"><label :for="`${formFieldId}-change-reason`">{{ tr('变更原因（可选）') }}</label></legend>
          <textarea :id="`${formFieldId}-change-reason`" v-model="changeReason" maxlength="500" class="textarea w-full" :placeholder="tr('可选：说明本次调整目的；该内容会写入版本历史和审计日志。')"></textarea>
        </fieldset>
        <div class="mt-4 flex flex-wrap items-center justify-between gap-2">
          <span v-if="isDirty" class="badge badge-warning badge-soft">{{ tr('有未发布修改') }}</span>
          <div class="ml-auto flex flex-wrap justify-end gap-2">
            <button type="button" class="btn btn-ghost" :disabled="saving || !isDirty" @click="loadConfiguration()">{{ tr('放弃修改') }}</button>
            <button type="button" class="btn btn-neutral" :disabled="saving || !isDirty" @click="saveConfiguration">
              <span v-if="saving" class="loading loading-spinner loading-sm"></span>
              {{ tr('发布配置') }}
            </button>
          </div>
        </div>
      </section>
    </div>
  </div>
</template>
