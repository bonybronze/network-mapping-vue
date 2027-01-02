<script setup>
import { useResourceEvents } from '@/composables/useResourceEvents'
import { tr } from '../i18n/index.js'
import AutoTooltip from '@/components/AutoTooltip.vue'
import { scannerStatus as resolveScannerStatus } from '../utils/scannerStatus.js'

import { nativeServices, udpServices } from '@/utils/serviceDetection'
import { formatDateTime as formatSystemDateTime } from '../i18n/time.js'
import { computed, onBeforeUnmount, ref, useId, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AppAlert from '@/components/AppAlert.vue'
import EmptyState from '@/components/EmptyState.vue'
import ConfirmDialog from '@/components/ConfirmDialog.vue'
import VersionUpdateBadge from '@/components/VersionUpdateBadge.vue'
import ScannerLatencyChart from '@/components/ScannerLatencyChart.vue'
import ScannerDiagnostics from '@/components/ScannerDiagnostics.vue'
import DeploymentBadges from '@/components/DeploymentBadges.vue'
import { useUnsavedChanges } from '@/composables/useUnsavedChanges'
import http from '@/utils/http'

const formFieldId = useId()
const route = useRoute()
const router = useRouter()
const scannerId = computed(() => String(route.params.id || ''))

const scannerDetail = ref(null)
const confirmDialog = ref(null)
const isLoading = ref(false)
const loadFailed = ref(false)
const notFound = ref(false)
const actionLoading = ref(false)
const alerts = ref([])
const registrationSecret = ref(null)
const copiedField = ref(null)
const editForm = ref({ name: '', location: '', tag: '', remark: '' })

function pushAlert(type, title, description = '', timeout = 7000) {
  alerts.value.unshift({ id: crypto.randomUUID(), type, title, description, timeout })
}

function closeAlert(id) {
  alerts.value = alerts.value.filter((item) => item.id !== id)
}

async function copyToClipboard(text, field) {
  if (!text) return
  try {
    await navigator.clipboard.writeText(text)
  } catch {
    const textarea = document.createElement('textarea')
    textarea.value = text
    textarea.setAttribute('readonly', '')
    textarea.style.position = 'fixed'
    textarea.style.opacity = '0'
    document.body.appendChild(textarea)
    textarea.select()
    document.execCommand('copy')
    document.body.removeChild(textarea)
  }
  copiedField.value = field
  window.setTimeout(() => {
    if (copiedField.value === field) copiedField.value = null
  }, 1600)
}
const hasUnsavedChanges = computed(() => {
  if (!scannerDetail.value) return false
  return editForm.value.name !== (scannerDetail.value.name || '')
    || editForm.value.location !== (scannerDetail.value.location || '')
    || editForm.value.tag !== (scannerDetail.value.tag || '')
    || editForm.value.remark !== (scannerDetail.value.remark || '')
})

function formatDate(value) {
  if (!value) return '-'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '-'
  return formatSystemDateTime(date)
}

function formatUptime(value) {
  const seconds = Number(value)
  if (!Number.isFinite(seconds) || seconds < 0) return '-'
  const days = Math.floor(seconds / 86400)
  const hours = Math.floor((seconds % 86400) / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  return tr("{0} 天 {1} 小时 {2} 分钟", [days, hours, minutes])
}

function formatRam(value) {
  const megabytes = Number(value)
  if (!Number.isFinite(megabytes) || megabytes < 0) return '-'
  if (megabytes >= 1024) return `${(megabytes / 1024).toFixed(1)} GB`
  return `${megabytes} MB`
}

function formatLatency(value) {
  const milliseconds = Number(value)
  if (!Number.isFinite(milliseconds) || milliseconds < 0) return '--'
  if (milliseconds < 10) return `${milliseconds.toFixed(1)} ms`
  return `${Math.round(milliseconds)} ms`
}

function latencyBadge(latency) {
  if (!latency || latency.stale) return 'badge-ghost'
  if (latency.severity === 'critical') return 'badge-error'
  if (latency.severity === 'warning') return 'badge-warning'
  return 'badge-success'
}

const scannerStatus = computed(() => resolveScannerStatus(scannerDetail.value))

let detailVersion = 0, disposed = false

async function loadScanner({ silent = false } = {}) {
  if (disposed || !scannerId.value) return
  const version = ++detailVersion, id = scannerId.value
  if (!silent) isLoading.value = true
  if (!silent) {
    loadFailed.value = false
    notFound.value = false
    scannerDetail.value = null
  }

  try {
    const response = await http.get(`/api/scanner/${id}`)
    if (disposed || version !== detailVersion || id !== scannerId.value) return
    if (response.data?.success !== true || !response.data?.data) {
      throw new Error(tr("服务器未返回有效扫描器信息"))
    }
    scannerDetail.value = response.data.data
    if (!silent) {
      editForm.value = {
        name: scannerDetail.value.name || '',
        location: scannerDetail.value.location || '',
        tag: scannerDetail.value.tag || '',
        remark: scannerDetail.value.remark || ''
      }
    }
  } catch (error) {
    if (disposed || version !== detailVersion) return
    console.error('load scanner detail failed', error)
    if (!silent) {
      notFound.value = error?.response?.status === 404
      loadFailed.value = !notFound.value
    }
  } finally {
    if (!disposed && version === detailVersion) isLoading.value = false
  }
}

async function runAction(action, successMessage) {
  actionLoading.value = true
  try {
    await action()
    pushAlert('success', successMessage)
    await loadScanner({ silent: true })
    return true
  } catch (error) {
    console.error('scanner action failed', error)
    pushAlert('error', tr("操作失败"), error?.response?.status === 403 ? tr("仅管理员可以执行此操作") : tr("操作失败，请稍后重试"))
    return false
  } finally {
    actionLoading.value = false
  }
}

async function saveScanner() {
  if (!editForm.value.name.trim()) return false
  const normalizedName = editForm.value.name.trim()
  const saved = await runAction(() => http.put(`/api/scanner/${scannerId.value}`, {
    ...editForm.value,
    name: normalizedName
  }), tr("扫描器信息已更新"))
  if (saved) editForm.value.name = normalizedName
  return saved
}

const { allowNextRouteLeave } = useUnsavedChanges(hasUnsavedChanges, saveScanner, confirmDialog)

function toggleScanner() {
  const enabled = scannerDetail.value?.is_enable !== true
  return runAction(() => http.post(`/api/scanner/${scannerId.value}/enabled`, { enabled }), enabled ? tr("扫描器已启用") : tr("扫描器已禁用，运行任务已释放"))
}

async function reissueToken() {
  if (!await confirmDialog.value.ask({ message: tr("重签凭据会立即废止当前运行 Token，确定继续吗？"), confirmText: tr("重签凭据"), danger: true })) return
  actionLoading.value = true
  try {
    const response = await http.post(`/api/scanner/${scannerId.value}/reissue-token`)
    registrationSecret.value = response.data?.data || null
    pushAlert('success', tr("新注册凭据已生成，请立即保存"))
    await loadScanner({ silent: true })
  } catch (error) {
    pushAlert('error', tr("凭据重签失败"), error?.response?.status === 403 ? tr("仅管理员可以执行此操作") : '')
  } finally {
    actionLoading.value = false
  }
}

async function deleteScanner() {
  if (!await confirmDialog.value.ask({ message: tr("确定删除该扫描器吗？历史任务和结果会保留。"), confirmText: tr("删除"), danger: true })) return
  actionLoading.value = true
  try {
    await http.delete(`/api/scanner/${scannerId.value}`)
    allowNextRouteLeave()
    await router.push('/scanner')
  } catch (error) {
    pushAlert('error', tr("删除扫描器失败"), error?.response?.status === 403 ? tr("仅管理员可以执行此操作") : '')
    actionLoading.value = false
  }
}



watch(scannerId, () => {
  loadScanner()
}, { immediate: true })


useResourceEvents(() => scannerId.value ? `/api/scanner/${scannerId.value}/events` : null, () => loadScanner({ silent: true }), { busy: () => isLoading.value || actionLoading.value })
onBeforeUnmount(() => { disposed = true; detailVersion++ })
</script>

<template>
  <div class="page-shell">
    <ConfirmDialog ref="confirmDialog" />
    <div class="pointer-events-none fixed right-4 top-20 z-50 flex w-[calc(100vw-2rem)] flex-col items-end gap-2 sm:w-auto">
      <AppAlert v-for="alert in alerts" :key="alert.id" class="pointer-events-auto" v-bind="alert" @close="closeAlert(alert.id)" />
    </div>
    <div class="mb-4 flex flex-col items-start justify-between gap-3 sm:flex-row">
      <div>
        <h1 class="page-title">{{ scannerDetail?.name || tr("扫描器详情") }}</h1>
        <p class="mt-1 break-all text-sm opacity-70">ID：{{ scannerId }}</p>
      </div>
      <router-link to="/scanner" class="btn btn-ghost btn-sm">{{ tr("返回列表") }}</router-link>
    </div>

    <div v-if="isLoading" class="grid min-h-80 place-items-center rounded-lg bg-base-200/60">
      <span class="loading loading-spinner loading-md"></span>
    </div>

    <EmptyState
      v-else-if="notFound"
      type="error"
      :title="tr(&quot;扫描器不存在&quot;)"
      :message="tr(&quot;该扫描器可能已被删除，或链接中的 ID 无效。&quot;)"
    />

    <EmptyState
      v-else-if="loadFailed"
      type="error"
      :title="tr(&quot;扫描器详情加载失败&quot;)"
      :message="tr(&quot;无法从服务器获取扫描器信息，请稍后重试。&quot;)"
    />

    <div v-else-if="scannerDetail" class="space-y-5">
      <section class="card bg-base-100 card-border border-base-300 p-4">
        <h3 class="font-semibold mb-3">{{ tr("基本信息") }}</h3>
        <div class="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
          <div class="rounded-lg bg-base-200/60 p-3"><span class="opacity-70">{{ tr("名称：") }}</span>{{ scannerDetail.name || tr("未命名扫描器") }}</div>
          <div class="rounded-lg bg-base-200/60 p-3 break-all"><span class="opacity-70">ID：</span>{{ scannerDetail.scanner_id }}</div>
          <div class="rounded-lg bg-base-200/60 p-3"><span class="opacity-70">{{ tr("位置：") }}</span>{{ scannerDetail.location || '-' }}</div>
          <div class="rounded-lg bg-base-200/60 p-3"><span class="opacity-70">IP：</span>{{ scannerDetail.ip_address || '-' }}</div>
          <div class="rounded-lg bg-base-200/60 p-3">
            <span class="opacity-70">{{ tr("状态：") }}</span>
            <AutoTooltip :content="scannerStatus.title" :disabled="!scannerStatus.title" :copyable="false"><span class="badge badge-sm" :class="[scannerStatus.class, { 'cursor-help': scannerStatus.title }]" :tabindex="scannerStatus.title ? 0 : undefined">{{ scannerStatus.text }}</span></AutoTooltip>
          </div>
          <div class="rounded-lg bg-base-200/60 p-3"><span class="opacity-70">{{ tr("创建者：") }}</span>{{ scannerDetail.creator || '-' }}</div>
          <div class="rounded-lg bg-base-200/60 p-3"><span class="opacity-70">{{ tr("创建时间：") }}</span>{{ formatDate(scannerDetail.create_time) }}</div>
          <div class="rounded-lg bg-base-200/60 p-3"><span class="opacity-70">{{ tr("注册时间：") }}</span>{{ formatDate(scannerDetail.register_time) }}</div>
          <div class="rounded-lg bg-base-200/60 p-3"><span class="opacity-70">{{ tr("更新时间：") }}</span>{{ formatDate(scannerDetail.update_time) }}</div>
          <div class="rounded-lg bg-base-200/60 p-3"><span class="opacity-70">{{ tr("最后心跳：") }}</span>{{ formatDate(scannerDetail.last_seen_at) }}</div>
          <div class="rounded-lg bg-base-200/60 p-3">
            <p class="mb-1 opacity-70">{{ tr('部署方式') }}</p>
            <DeploymentBadges :deployment="scannerDetail.deployment" />
          </div>
          <div class="rounded-lg bg-base-200/60 p-3">
            <span class="opacity-70">{{ tr("当前任务：") }}</span>
            <router-link v-if="scannerDetail.current_task_id" class="link link-neutral" :to="`/task/${scannerDetail.current_task_id}`">
              {{ scannerDetail.current_task_id }}
            </router-link>
            <span v-else>-</span>
          </div>
          <div class="rounded-lg bg-base-200/60 p-3">
            <div class="flex flex-wrap items-center gap-2">
              <div><span class="opacity-70">{{ tr("扫描器版本：") }}</span>{{ scannerDetail.scanner_version || '-' }}</div>
              <VersionUpdateBadge component="scanner" :current-version="scannerDetail.scanner_version || ''" />
            </div>
          </div>
          <div class="rounded-lg bg-base-200/60 p-3"><span class="opacity-70">{{ tr("标签：") }}</span>{{ scannerDetail.tag || '-' }}</div>
          <div class="rounded-lg bg-base-200/60 p-3"><span class="opacity-70">{{ tr("备注：") }}</span>{{ scannerDetail.remark || '-' }}</div>
        </div>
      </section>

      <div class="grid grid-cols-1 items-start gap-5 xl:grid-cols-3">
        <section class="min-w-0 space-y-5 xl:col-span-2">
          <ScannerLatencyChart :scanner-id="scannerId" />
          <ScannerDiagnostics :scanner="scannerDetail" />

          <div class="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <div class="card bg-base-100 card-border border-base-300 p-4">
              <h3 class="font-semibold mb-3">{{ tr("运行环境") }}</h3>
              <div class="grid grid-cols-1 gap-3 text-sm">
                <div class="rounded-lg bg-base-200/60 p-3"><span class="opacity-70">{{ tr("系统版本：") }}</span>{{ scannerDetail.system_version || '-' }}</div>
                <div class="rounded-lg bg-base-200/60 p-3"><span class="opacity-70">{{ tr("CPU 型号：") }}</span>{{ scannerDetail.cpu_model || '-' }}</div>
                <div class="rounded-lg bg-base-200/60 p-3"><span class="opacity-70">{{ tr("CPU 核心数：") }}</span>{{ scannerDetail.cpus ?? '-' }}<span v-if="scannerDetail.cpu_usage_pct != null" class="ml-2 text-xs opacity-70">({{ Number(scannerDetail.cpu_usage_pct).toFixed(1) }}%)</span></div>
                <div class="rounded-lg bg-base-200/60 p-3"><span class="opacity-70">RAM：</span>{{ formatRam(scannerDetail.ram) }}<span v-if="scannerDetail.mem_usage_pct != null" class="ml-2 text-xs opacity-70">({{ Number(scannerDetail.mem_usage_pct).toFixed(1) }}%)</span></div>
                <div class="rounded-lg bg-base-200/60 p-3"><span class="opacity-70">{{ tr("能力等级 / 实测吞吐：") }}</span><span class="badge badge-xs mr-1.5" :class="scannerDetail.capacity_tier === 'high' ? 'badge-success' : scannerDetail.capacity_tier === 'throttled' ? 'badge-error' : scannerDetail.capacity_tier === 'low' ? 'badge-warning' : 'badge-info'">{{ scannerDetail.capacity_tier || 'standard' }}</span><span class="font-mono text-xs">{{ scannerDetail.measured_pps_ewma ? `${(scannerDetail.measured_pps_ewma / 1000).toFixed(1)} kpps` : '-' }}</span><span v-if="scannerDetail.active_pps != null" class="ml-2 font-mono text-xs opacity-70">({{ tr("当前") }} {{ (scannerDetail.active_pps / 1000).toFixed(1) }} kpps)</span></div>
                <div v-if="scannerDetail.configured_rate" class="rounded-lg bg-base-200/60 p-3"><span class="opacity-70">{{ tr("生效发包上限：") }}</span><span class="font-mono text-xs">{{ scannerDetail.configured_rate.toLocaleString() }} pps</span></div>
                <div class="rounded-lg bg-base-200/60 p-3"><span class="opacity-70">{{ tr("运行时间：") }}</span>{{ formatUptime(scannerDetail.uptime) }}</div>
              </div>
            </div>

            <div class="card bg-base-100 card-border border-base-300 p-4">
              <h3 class="font-semibold mb-3">{{ tr("网络协议探测") }}</h3>
              <div class="space-y-3 text-sm">
                <div class="rounded-lg bg-base-200/60 p-3">
                  <div class="flex items-center justify-between gap-2">
                    <span class="font-medium">IPv4</span>
                    <span class="badge badge-sm" :class="scannerDetail.supports_ipv4 && scannerDetail.ipv4_ready ? 'badge-success' : 'badge-ghost'">
                      {{ scannerDetail.supports_ipv4 && scannerDetail.ipv4_ready ? tr("可用") : tr("不可用") }}
                    </span>
                  </div>
                  <div class="mt-2 break-all text-xs opacity-70">{{ tr("公网地址：") }}{{ scannerDetail.public_ipv4 || '-' }}</div>
                  <div v-if="scannerDetail.network_status_reason?.ipv4" class="mt-1 break-all text-xs text-warning">{{ scannerDetail.network_status_reason.ipv4 }}</div>
                </div>
                <div class="rounded-lg bg-base-200/60 p-3">
                  <div class="flex items-center justify-between gap-2">
                    <span class="font-medium">IPv6</span>
                    <span class="badge badge-sm" :class="scannerDetail.supports_ipv6 && scannerDetail.ipv6_ready ? 'badge-success' : 'badge-ghost'">
                      {{ scannerDetail.supports_ipv6 && scannerDetail.ipv6_ready ? tr("可用") : tr("不可用") }}
                    </span>
                  </div>
                  <div class="mt-2 break-all text-xs opacity-70">{{ tr("公网地址：") }}{{ scannerDetail.public_ipv6 || '-' }}</div>
                  <div v-if="scannerDetail.network_status_reason?.ipv6" class="mt-1 break-all text-xs text-warning">{{ scannerDetail.network_status_reason.ipv6 }}</div>
                </div>
                <div class="rounded-lg bg-base-200/60 p-3">
                  <p class="font-medium">{{ tr("原生服务探测") }}</p>
                  <p class="mt-1 text-xs opacity-60">{{ tr("每端点协议预算：") }}{{ scannerDetail.scan_capabilities?.max_service_probes ?? tr("未声明") }}</p>
                  <div class="mt-2 flex flex-wrap gap-2">
                    <span v-for="service in [...nativeServices, ...udpServices]" :key="service.value" class="badge badge-outline badge-sm" :class="scannerDetail.scan_capabilities?.service_protocols?.includes(service.value) ? 'badge-success' : 'badge-ghost'">{{ service.label }} · {{ scannerDetail.scan_capabilities?.service_protocols?.includes(service.value) ? tr("已支持") : tr("未声明") }}</span>
                  </div>
                </div>
                <div class="text-xs opacity-60">{{ tr("检测时间：") }}{{ formatDate(scannerDetail.network_capabilities_updated_at) }}</div>
              </div>
            </div>
          </div>
        </section>

        <aside class="min-w-0 space-y-5 xl:col-span-1">
          <div class="card bg-base-100 card-border border-base-300 p-4">
            <h3 class="font-semibold mb-3">{{ tr("服务端通信") }}</h3>
            <div v-if="scannerDetail.latency" class="space-y-3 text-sm">
              <div class="flex items-center justify-between rounded-lg bg-base-200/60 p-3">
                <span class="opacity-70">{{ tr("估算网络 RTT") }}</span>
                <span class="badge" :class="latencyBadge(scannerDetail.latency)">
                  {{ formatLatency(scannerDetail.latency.network_rtt_ms) }}
                </span>
              </div>
              <div class="rounded-lg bg-base-200/60 p-3">
                <div><span class="opacity-70">{{ tr("HTTPS 总 RTT：") }}</span>{{ formatLatency(scannerDetail.latency.rtt_ms) }}</div>
                <div class="mt-2"><span class="opacity-70">{{ tr("服务端处理：") }}</span>{{ formatLatency(scannerDetail.latency.server_processing_ms) }}</div>
              </div>
              <div class="text-xs" :class="scannerDetail.latency.stale ? 'text-warning' : 'opacity-60'">
                {{ scannerDetail.latency.stale ? tr("样本已过期 · ") : tr("测量时间：") }}{{ formatDate(scannerDetail.latency.measured_at) }}
              </div>
            </div>
            <div v-else class="rounded-lg bg-base-200/60 p-3 text-sm opacity-60"> {{ tr("暂无样本；升级扫描器并完成两个心跳周期后开始上报。") }} </div>
          </div>

          <div class="card bg-base-100 card-border border-base-300 p-4">
            <h3 class="font-semibold mb-3">{{ tr("扫描器管理") }}</h3>
            <div class="grid gap-3">
              <router-link :to="{ name: 'scanner-generation', params: { id: scannerId } }" class="btn btn-outline">{{ tr('任务生成策略') }}</router-link>
              <router-link :to="{ name: 'scanner-configuration', params: { id: scannerId } }" class="btn btn-outline"> {{ tr("扫描配置") }} </router-link>
              <fieldset class="fieldset min-w-0 w-full">
                <legend class="fieldset-legend"><label :for="`${formFieldId}-name`">{{ tr("名称") }} <span class="text-error">*</span></label></legend>
                <input :id="`${formFieldId}-name`" v-model="editForm.name" class="input w-full" :placeholder="tr(&quot;名称&quot;)" :disabled="actionLoading" />
              </fieldset>
              <fieldset class="fieldset min-w-0 w-full">
                <legend class="fieldset-legend"><label :for="`${formFieldId}-location`">{{ tr("位置") }}</label></legend>
                <input :id="`${formFieldId}-location`" v-model="editForm.location" class="input w-full" :placeholder="tr(&quot;位置&quot;)" :disabled="actionLoading" />
              </fieldset>
              <fieldset class="fieldset min-w-0 w-full">
                <legend class="fieldset-legend"><label :for="`${formFieldId}-tag`">{{ tr("标签") }}</label></legend>
                <input :id="`${formFieldId}-tag`" v-model="editForm.tag" class="input w-full" :placeholder="tr(&quot;标签&quot;)" :disabled="actionLoading" />
              </fieldset>
              <fieldset class="fieldset min-w-0 w-full">
                <legend class="fieldset-legend"><label :for="`${formFieldId}-remark`">{{ tr("备注") }}</label></legend>
                <textarea :id="`${formFieldId}-remark`" v-model="editForm.remark" class="textarea w-full" :placeholder="tr(&quot;备注&quot;)" :disabled="actionLoading"></textarea>
              </fieldset>
              <button class="btn btn-neutral" :disabled="actionLoading || !editForm.name.trim()" @click="saveScanner">{{ tr("保存信息") }}</button>
              <div class="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-1 2xl:grid-cols-2">
                <button class="btn btn-outline" :disabled="actionLoading" @click="toggleScanner">{{ scannerDetail.is_enable ? tr("禁用") : tr("启用") }}</button>
                <button class="btn btn-outline" :disabled="actionLoading" @click="reissueToken">{{ tr("重签凭据") }}</button>
              </div>
              <button class="btn btn-error btn-outline" :disabled="actionLoading" @click="deleteScanner">{{ tr("删除扫描器") }}</button>
            </div>
            <div v-if="registrationSecret" class="mt-4 space-y-2 rounded-box border border-warning bg-warning/10 p-3 text-sm">
              <div class="flex items-center justify-between gap-2">
                <p class="font-medium">{{ tr("一次性注册凭据") }}</p>
                <button type="button" class="btn btn-ghost btn-xs" @click="registrationSecret = null">{{ tr("关闭") }}</button>
              </div>
              <div class="space-y-1">
                <span class="block text-xs opacity-70">Scanner ID</span>
                <div class="flex items-center gap-2">
                  <code class="flex-1 truncate rounded-lg bg-base-100/80 px-2.5 py-1.5 text-xs">{{ registrationSecret.scanner_id }}</code>
                  <button type="button" class="btn btn-ghost btn-xs shrink-0" @click="copyToClipboard(registrationSecret.scanner_id, 'id')">
                    {{ copiedField === 'id' ? tr("已复制") : tr("复制") }}
                  </button>
                </div>
              </div>
              <div class="space-y-1">
                <span class="block text-xs opacity-70">Registration Token</span>
                <div class="flex items-center gap-2">
                  <code class="flex-1 truncate rounded-lg bg-base-100/80 px-2.5 py-1.5 text-xs">{{ registrationSecret.registration_token }}</code>
                  <button type="button" class="btn btn-ghost btn-xs shrink-0" @click="copyToClipboard(registrationSecret.registration_token, 'token')">
                    {{ copiedField === 'token' ? tr("已复制") : tr("复制") }}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </aside>
      </div>
    </div>
  </div>
</template>
