<script setup>
import GroupValueInput from '@/components/GroupValueInput.vue'
const proxyPending = ref(0)

import { tr } from '../i18n/index.js'

import { computed, inject, onMounted, ref, useId } from 'vue'
import { CircleX, SquarePen } from '@lucide/vue'
import AppAlert from '@/components/AppAlert.vue'
import ConfirmDialog from '@/components/ConfirmDialog.vue'
import GeneralSettings from '@/components/GeneralSettings.vue'
import NetworkProxySettings from '@/components/NetworkProxySettings.vue'
import ConfigCheckPanel from '@/components/ConfigCheckPanel.vue'
import SseConnectionSettings from '@/components/SseConnectionSettings.vue'
import { useUnsavedChanges } from '@/composables/useUnsavedChanges'
import http from '@/utils/http'

const formFieldId = useId()
const isAdmin = inject('isAdmin', ref(false))
const alerts = ref([])
const generalSettings = ref(null)
const generalDirty = ref(false)
const sseSettings = ref(null)
const sseDirty = ref(false)
const networkProxy = ref(null)
const networkProxyDirty = ref(false)

const listenConfig = ref({
  host: '',
  port: null
})

const securityConfig = ref({
  maxLoginRetries: 3,
  lockMinutes: 30,
  apiRateLimit: 50,
  pageRateLimit: 50
})
const securityLimits = ref({
  minimumRetries: 1,
  maximumRetries: 4,
  minimumLockMinutes: 1,
  maximumLockMinutes: 1440
})

const sessionSettings = ref({
  sessionTtlMinutes: 45,
  keepaliveMaxMinutes: 0,
  invalidateOtherSessions: false
})
const sessionLimits = ref({
  minimumMinutes: 5,
  maximumMinutes: 1440,
  keepaliveMinimumMinutes: 0,
  keepaliveMaximumMinutes: 360,
  keepaliveStepMinutes: 10,
  keepaliveIncrementMinutes: 10
})

const BUILT_IN_CLIENT_IP_HEADERS = ['x-forwarded-for', 'forwarded']
const HTTP_HEADER_NAME_PATTERN = /^[!#$%&'*+\-.^_\x60|~0-9A-Za-z]+$/
const trustedProxySettings = ref({
  trustedProxyCidrsText: '',
  clientIpHeaderMode: 'x-forwarded-for',
  customClientIpHeader: ''
})
const trustedProxyLimits = ref({
  maximumCidrs: 32,
  maximumHeaderNameLength: 64,
  supportsCustomHeader: false
})

const savedSecurityConfig = ref({ ...securityConfig.value })
const savedSessionSettings = ref({
  sessionTtlMinutes: sessionSettings.value.sessionTtlMinutes,
  keepaliveMaxMinutes: sessionSettings.value.keepaliveMaxMinutes
})
const savedTrustedProxySettings = ref({ ...trustedProxySettings.value })
const loadingListenConfig = ref(false)
const listenConfigLoadFailed = ref(false)
const loadingSecurityConfig = ref(false)
const savingSecurityConfig = ref(false)
const editingSecurity = ref(false)
const loadingSessionSettings = ref(false)
const savingSessionSettings = ref(false)
const editingSession = ref(false)
const loadingTrustedProxySettings = ref(false)
const savingTrustedProxySettings = ref(false)
const editingTrustedProxy = ref(false)

function pushAlert(type, title, description = '', timeout = 7000) {
  alerts.value.unshift({
    id: crypto.randomUUID(),
    type,
    title,
    description,
    timeout
  })
}

function closeAlert(id) {
  alerts.value = alerts.value.filter((alert) => alert.id !== id)
}

const showSecuritySave = computed(
  () => editingSecurity.value && JSON.stringify(securityConfig.value) !== JSON.stringify(savedSecurityConfig.value)
)
const showSessionSave = computed(() => editingSession.value && (
  sessionSettings.value.sessionTtlMinutes !== savedSessionSettings.value.sessionTtlMinutes
  || sessionSettings.value.keepaliveMaxMinutes !== savedSessionSettings.value.keepaliveMaxMinutes
  || sessionSettings.value.invalidateOtherSessions
))
function resolvedClientIpHeader(settings) {
  return settings.clientIpHeaderMode === 'custom'
    ? settings.customClientIpHeader.trim().toLowerCase()
    : settings.clientIpHeaderMode
}

function comparableTrustedProxySettings(settings) {
  return {
    trustedProxyCidrsText: settings.trustedProxyCidrsText,
    clientIpHeader: resolvedClientIpHeader(settings)
  }
}

const showTrustedProxySave = computed(() => editingTrustedProxy.value && (
  JSON.stringify(comparableTrustedProxySettings(trustedProxySettings.value))
    !== JSON.stringify(comparableTrustedProxySettings(savedTrustedProxySettings.value))
))
const trustedProxyHeaderLabel = computed(() => {
  if (trustedProxySettings.value.clientIpHeaderMode === 'x-forwarded-for') return 'X-Forwarded-For'
  if (trustedProxySettings.value.clientIpHeaderMode === 'forwarded') return tr("Forwarded（RFC 7239）")
  return trustedProxySettings.value.customClientIpHeader.trim() || '—'
})
const keepaliveRangeTicks = computed(() => {
  const min = sessionLimits.value.keepaliveMinimumMinutes
  const max = sessionLimits.value.keepaliveMaximumMinutes
  const ticks = []
  for (let v = min; v <= max; v += 60) ticks.push(v)
  if (ticks[ticks.length - 1] !== max) ticks.push(max)
  return ticks
})
const trustedProxyCidrs = computed(() => trustedProxySettings.value.trustedProxyCidrsText
  .split(/[\n,]+/)
  .map((value) => value.trim())
  .filter(Boolean))
const customClientIpHeaderError = computed(() => {
  if (trustedProxySettings.value.clientIpHeaderMode !== 'custom') return ''
  const value = trustedProxySettings.value.customClientIpHeader.trim()
  if (!value) return tr("请输入自定义请求头名称。")
  if (value.length > trustedProxyLimits.value.maximumHeaderNameLength) {
    return tr("请求头名称不能超过 {0} 个字符。", [trustedProxyLimits.value.maximumHeaderNameLength])
  }
  if (!HTTP_HEADER_NAME_PATTERN.test(value)) {
    return tr("请求头名称包含空格、冒号或其他非法字符。")
  }
  return ''
})
const hasUnsavedChanges = computed(() => (
  generalDirty.value
  ||
  networkProxyDirty.value
  ||
  showSecuritySave.value
  || showSessionSave.value
  || showTrustedProxySave.value
  || (isAdmin.value && sseDirty.value)
))

function clampLoginRetries() {
  let value = Number(securityConfig.value.maxLoginRetries)
  if (!Number.isFinite(value)) value = 3
  value = Math.floor(value)
  value = Math.max(securityLimits.value.minimumRetries, value)
  value = Math.min(securityLimits.value.maximumRetries, value)
  securityConfig.value.maxLoginRetries = value
}

function normalizeLockMinutes() {
  let value = Number(securityConfig.value.lockMinutes)
  if (!Number.isFinite(value)) value = 30
  value = Math.floor(value)
  value = Math.max(securityLimits.value.minimumLockMinutes, value)
  value = Math.min(securityLimits.value.maximumLockMinutes, value)
  securityConfig.value.lockMinutes = value
}

function normalizeRateLimit(field) {
  let value = Number(securityConfig.value[field])
  if (!Number.isFinite(value)) value = 50
  value = Math.max(0, Math.floor(value))
  securityConfig.value[field] = value
}

function applySecurityConfig(data) {
  securityLimits.value = {
    minimumRetries: Number(data?.minimumRetries) || 1,
    maximumRetries: Number(data?.maximumRetries) || 4,
    minimumLockMinutes: Number(data?.minimumLockMinutes) || 1,
    maximumLockMinutes: Number(data?.maximumLockMinutes) || 1440
  }
  const next = {
    ...securityConfig.value,
    maxLoginRetries: Number(data?.maxLoginRetries) || 3,
    lockMinutes: Number(data?.lockMinutes) || 30
  }
  securityConfig.value = next
  savedSecurityConfig.value = { ...next }
  editingSecurity.value = false
}

async function fetchSecurityConfig() {
  loadingSecurityConfig.value = true
  try {
    const response = await http.get('/api/config/security/login-lockout')
    if (response.data?.success !== true || !response.data?.data) {
      throw new Error(tr("服务器未返回有效登录锁定策略"))
    }
    applySecurityConfig(response.data.data)
  } catch (error) {
    console.error('fetch login lockout settings failed', error)
    pushAlert(
      'error',
      tr("登录锁定策略加载失败"),
      error?.response?.status === 403 ? tr("仅管理员可以查看登录锁定策略。") : tr("请稍后刷新页面重试。")
    )
  } finally {
    loadingSecurityConfig.value = false
  }
}

function toggleSecurityEdit() {
  if (loadingSecurityConfig.value || savingSecurityConfig.value) return
  if (editingSecurity.value) {
    securityConfig.value = { ...savedSecurityConfig.value }
    editingSecurity.value = false
    return
  }
  editingSecurity.value = true
}

async function saveSecurityConfig() {
  if (savingSecurityConfig.value) return false
  clampLoginRetries()
  normalizeLockMinutes()
  normalizeRateLimit('apiRateLimit')
  normalizeRateLimit('pageRateLimit')
  savingSecurityConfig.value = true
  try {
    const response = await http.post('/api/config/security/login-lockout', {
      maxLoginRetries: securityConfig.value.maxLoginRetries,
      lockMinutes: securityConfig.value.lockMinutes
    })
    if (response.data?.success !== true || !response.data?.data) {
      throw new Error(tr("服务器未确认登录锁定策略写入成功"))
    }
    applySecurityConfig(response.data.data)
    pushAlert('success', tr("系统安全策略已保存"), tr("新的登录锁定策略已经即时生效。"), 6000)
    return true
  } catch (error) {
    console.error('save login lockout settings failed', error)
    pushAlert(
      'error',
      tr("系统安全策略保存失败"),
      error?.response?.data?.message || tr("请检查输入后重试。")
    )
    return false
  } finally {
    savingSecurityConfig.value = false
  }
}

async function fetchListenConfig() {
  loadingListenConfig.value = true
  listenConfigLoadFailed.value = false
  try {
    const response = await http.get('/api/config/server')
    const data = response.data?.data
    if (response.data?.success !== true || typeof data?.host !== 'string' || !Number.isInteger(data?.port)) {
      throw new Error(tr("服务器未返回有效 Web 监听配置"))
    }
    listenConfig.value = { host: data.host, port: data.port }
  } catch (error) {
    console.error('fetch server listen config failed', error)
    listenConfigLoadFailed.value = true
    pushAlert(
      'error',
      tr("Web 监听配置加载失败"),
      error?.response?.status === 403 ? tr("仅管理员可以查看 Web 监听配置。") : tr("请稍后刷新页面重试。")
    )
  } finally {
    loadingListenConfig.value = false
  }
}

function normalizeSessionTtl() {
  let value = Number(sessionSettings.value.sessionTtlMinutes)
  if (!Number.isFinite(value)) value = 45
  value = Math.floor(value)
  value = Math.max(sessionLimits.value.minimumMinutes, value)
  value = Math.min(sessionLimits.value.maximumMinutes, value)
  sessionSettings.value.sessionTtlMinutes = value
}

function normalizeKeepaliveMinutes() {
  const min = sessionLimits.value.keepaliveMinimumMinutes
  const max = sessionLimits.value.keepaliveMaximumMinutes
  const step = sessionLimits.value.keepaliveStepMinutes || 10
  let value = Number(sessionSettings.value.keepaliveMaxMinutes)
  if (!Number.isFinite(value)) value = 0
  value = Math.round(value / step) * step
  value = Math.max(min, Math.min(max, value))
  sessionSettings.value.keepaliveMaxMinutes = value
}

function applySessionSettings(data) {
  const sessionTtlMinutes = Number(data?.sessionTtlMinutes) || 45
  const keepaliveMaxMinutes = Number.isFinite(Number(data?.keepaliveMaxMinutes))
    ? Number(data.keepaliveMaxMinutes)
    : 0
  sessionLimits.value = {
    minimumMinutes: Number(data?.minimumMinutes) || 5,
    maximumMinutes: Number(data?.maximumMinutes) || 1440,
    keepaliveMinimumMinutes: Number.isFinite(Number(data?.keepaliveMinimumMinutes)) ? Number(data.keepaliveMinimumMinutes) : 0,
    keepaliveMaximumMinutes: Number(data?.keepaliveMaximumMinutes) || 360,
    keepaliveStepMinutes: Number(data?.keepaliveStepMinutes) || 10,
    keepaliveIncrementMinutes: Number(data?.keepaliveIncrementMinutes) || 10
  }
  sessionSettings.value = {
    sessionTtlMinutes,
    keepaliveMaxMinutes,
    invalidateOtherSessions: false
  }
  savedSessionSettings.value = { sessionTtlMinutes, keepaliveMaxMinutes }
  editingSession.value = false
}

function toggleSessionEdit() {
  if (loadingSessionSettings.value || savingSessionSettings.value) return
  if (editingSession.value) {
    sessionSettings.value = {
      sessionTtlMinutes: savedSessionSettings.value.sessionTtlMinutes,
      keepaliveMaxMinutes: savedSessionSettings.value.keepaliveMaxMinutes,
      invalidateOtherSessions: false
    }
    editingSession.value = false
    return
  }
  editingSession.value = true
}

async function fetchSessionSettings() {
  loadingSessionSettings.value = true
  try {
    const response = await http.get('/api/config/security/session')
    if (response.data?.success !== true || !response.data?.data) {
      throw new Error(tr("服务器未返回有效会话策略"))
    }
    applySessionSettings(response.data.data)
  } catch (error) {
    console.error('fetch session settings failed', error)
    pushAlert(
      'error',
      tr("会话策略加载失败"),
      error?.response?.status === 403 ? tr("仅管理员可以查看会话策略。") : tr("请稍后刷新页面重试。")
    )
  } finally {
    loadingSessionSettings.value = false
  }
}

async function saveSessionSettings() {
  if (savingSessionSettings.value) return false
  normalizeSessionTtl()
  normalizeKeepaliveMinutes()
  savingSessionSettings.value = true
  try {
    const response = await http.post('/api/config/security/session', {
      sessionTtlMinutes: sessionSettings.value.sessionTtlMinutes,
      keepaliveMaxMinutes: sessionSettings.value.keepaliveMaxMinutes,
      invalidateOtherSessions: sessionSettings.value.invalidateOtherSessions
    })
    if (response.data?.success !== true || !response.data?.data) {
      throw new Error(tr("服务器未确认会话策略写入成功"))
    }
    const invalidatedCount = Number(response.data.data.invalidatedSessionCount) || 0
    applySessionSettings(response.data.data)
    window.dispatchEvent(new CustomEvent('session-policy-updated'))
    const description = invalidatedCount > 0
      ? tr("新登录会话将使用新的有效期，另有 {0} 个会话已注销。", [invalidatedCount])
      : tr("新的会话有效期将在下次登录时生效，保活延长策略已即时更新。")
    pushAlert('success', tr("会话策略已保存"), description, 6000)
    return true
  } catch (error) {
    console.error('save session settings failed', error)
    pushAlert(
      'error',
      tr("会话策略保存失败"),
      error?.response?.data?.message || tr("请检查输入后重试。")
    )
    return false
  } finally {
    savingSessionSettings.value = false
  }
}

function applyTrustedProxySettings(data, limits = {}) {
  const configuredHeader = typeof data?.clientIpHeader === 'string'
    ? data.clientIpHeader.trim().toLowerCase()
    : 'x-forwarded-for'
  const clientIpHeaderMode = BUILT_IN_CLIENT_IP_HEADERS.includes(configuredHeader)
    ? configuredHeader
    : 'custom'
  const next = {
    trustedProxyCidrsText: Array.isArray(data?.trustedProxyCidrs)
      ? data.trustedProxyCidrs.join('\n')
      : '',
    clientIpHeaderMode,
    customClientIpHeader: clientIpHeaderMode === 'custom' ? configuredHeader : ''
  }
  trustedProxySettings.value = next
  savedTrustedProxySettings.value = { ...next }
  trustedProxyLimits.value = {
    maximumCidrs: Number(limits?.maximumCidrs) || 32,
    maximumHeaderNameLength: Number(limits?.maximumHeaderNameLength) || 64,
    supportsCustomHeader: limits?.supportsCustomHeader === true
  }
  proxyPending.value = 0
  editingTrustedProxy.value = false
}

function toggleTrustedProxyEdit() {
  if (loadingTrustedProxySettings.value || savingTrustedProxySettings.value) return
  if (editingTrustedProxy.value) {
    trustedProxySettings.value = { ...savedTrustedProxySettings.value }
    proxyPending.value = 0
    editingTrustedProxy.value = false
    return
  }
  editingTrustedProxy.value = true
}

async function fetchTrustedProxySettings() {
  loadingTrustedProxySettings.value = true
  try {
    const response = await http.get('/api/config/security/trusted-proxies')
    if (response.data?.success !== true || !response.data?.data) {
      throw new Error(tr("服务器未返回有效可信代理配置"))
    }
    applyTrustedProxySettings(response.data.data, response.data.limits)
  } catch (error) {
    console.error('fetch trusted proxy settings failed', error)
    pushAlert(
      'error',
      tr("可信代理配置加载失败"),
      error?.response?.status === 403 ? tr("仅管理员可以查看可信代理配置。") : tr("请稍后刷新页面重试。")
    )
  } finally {
    loadingTrustedProxySettings.value = false
  }
}

async function saveTrustedProxySettings() {
  if (savingTrustedProxySettings.value) return false
  if (proxyPending.value > 0) { pushAlert('warning', tr('请先添加输入内容或选择组，再保存配置。')); return false }
  if (customClientIpHeaderError.value) {
    pushAlert('warning', tr("自定义请求头无效"), customClientIpHeaderError.value)
    return false
  }
  if (trustedProxyCidrs.value.length > trustedProxyLimits.value.maximumCidrs) {
    pushAlert(
      'warning',
      tr("可信代理配置过多"),
      tr("最多允许 {0} 条 CIDR。", [trustedProxyLimits.value.maximumCidrs])
    )
    return false
  }
  savingTrustedProxySettings.value = true
  try {
    const response = await http.post('/api/config/security/trusted-proxies', {
      trustedProxyCidrs: trustedProxyCidrs.value,
      clientIpHeader: resolvedClientIpHeader(trustedProxySettings.value)
    })
    if (response.data?.success !== true || !response.data?.data) {
      throw new Error(tr("服务器未确认可信代理配置写入成功"))
    }
    applyTrustedProxySettings(response.data.data, response.data.limits)
    pushAlert('success', tr("可信代理配置已保存"), tr("新的来源 IP 解析规则已经即时生效。"), 6000)
    return true
  } catch (error) {
    console.error('save trusted proxy settings failed', error)
    pushAlert(
      'error',
      tr("可信代理配置保存失败"),
      error?.response?.data?.message || tr("请检查 CIDR 和代理请求头后重试。")
    )
    return false
  } finally {
    savingTrustedProxySettings.value = false
  }
}

async function saveAllSettings() {
  if (generalDirty.value && !await generalSettings.value?.save()) return false
  if (networkProxyDirty.value && !await networkProxy.value?.save()) return false
  if (showSecuritySave.value && !await saveSecurityConfig()) return false
  if (showSessionSave.value && !await saveSessionSettings()) return false
  if (showTrustedProxySave.value && !await saveTrustedProxySettings()) return false
  if (isAdmin.value && sseDirty.value && !await sseSettings.value?.save()) return false
  return true
}

const confirmDialog = ref(null)
useUnsavedChanges(hasUnsavedChanges, saveAllSettings, confirmDialog)

onMounted(() => {
  fetchListenConfig()
  fetchSecurityConfig()
  fetchSessionSettings()
  fetchTrustedProxySettings()
})
</script>

<template>
  <ConfirmDialog ref="confirmDialog" />
  <div class="pointer-events-none fixed right-4 top-20 z-50 flex w-[calc(100vw-2rem)] flex-col items-end gap-2 sm:w-auto">
    <AppAlert
      v-for="alert in alerts"
      :key="alert.id"
      class="pointer-events-auto"
      :type="alert.type"
      :title="alert.title"
      :description="alert.description"
      :timeout="alert.timeout"
      @close="closeAlert(alert.id)"
    />
  </div>

  <div class="page-shell">
    <div class="mb-4">
      <h1 class="page-title">{{ tr("系统设置") }}</h1>
      <p class="text-xs opacity-60">{{ tr("系统运行、安全策略与通知方式") }}</p>
    </div>

    <div class="grid grid-cols-1 gap-5">
      <ConfigCheckPanel endpoint="/api/config/check" />
      <GeneralSettings ref="generalSettings" @dirty="generalDirty = $event" />
      <NetworkProxySettings v-if="isAdmin" ref="networkProxy" @dirty="networkProxyDirty = $event" />
      <div class="card bg-base-100 card-border border-base-300 p-4">
        <div class="mb-3 flex items-start justify-between gap-3">
          <div>
            <h3 class="font-semibold">{{ tr("Web 监听配置") }}</h3>
            <p class="mt-1 text-xs opacity-60">{{ tr("读取服务端当前启动配置；如需调整，请修改 config.toml 并重启服务。") }}</p>
          </div>
          <span class="badge badge-ghost badge-sm">{{ tr("只读") }}</span>
        </div>

        <div v-if="loadingListenConfig" class="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div class="skeleton h-16 w-full rounded-box"></div>
          <div class="skeleton h-16 w-full rounded-box"></div>
        </div>
        <div v-else-if="listenConfigLoadFailed" class="alert alert-error alert-soft text-sm"> {{ tr("无法读取当前 Web 监听配置，请刷新页面重试。") }} </div>
        <dl v-else class="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div class="rounded-box border border-base-300 bg-base-200/40 px-4 py-3">
            <dt class="text-xs opacity-60">{{ tr("监听主机") }}</dt>
            <dd class="mt-1 font-mono text-sm">{{ listenConfig.host || '--' }}</dd>
          </div>
          <div class="rounded-box border border-base-300 bg-base-200/40 px-4 py-3">
            <dt class="text-xs opacity-60">{{ tr("监听端口") }}</dt>
            <dd class="mt-1 font-mono text-sm">{{ listenConfig.port ?? '--' }}</dd>
          </div>
        </dl>
      </div>

      <div class="card bg-base-100 card-border border-base-300 p-4">
        <div class="mb-3 flex flex-wrap items-start justify-between gap-3 border-b border-base-300 pb-3">
          <div>
            <h3 class="font-semibold">{{ tr("来源 IP 可信代理") }}</h3>
            <p class="mt-1 text-xs opacity-60">{{ tr("统一控制请求日志、审计、限流和扫描器接口如何从反向代理请求头还原客户端地址。") }}</p>
          </div>
          <button
            type="button"
            class="btn btn-ghost btn-sm"
            :disabled="loadingTrustedProxySettings || savingTrustedProxySettings"
            @click="toggleTrustedProxyEdit"
          >
            <CircleX v-if="editingTrustedProxy" :size="15" aria-hidden="true" />
            <SquarePen v-else :size="15" aria-hidden="true" />
            {{ tr(editingTrustedProxy ? "取消编辑" : "编辑配置") }}
          </button>
        </div>

        <div v-if="loadingTrustedProxySettings" class="flex items-center gap-2 py-3 text-sm opacity-60">
          <span class="loading loading-spinner loading-sm"></span> {{ tr("正在读取可信代理配置...") }} </div>

        <fieldset v-else :disabled="savingTrustedProxySettings" class="space-y-4">
          <div v-if="editingTrustedProxy" class="alert alert-warning alert-soft py-3 text-sm">
            <span>{{ tr("此配置影响全站来源 IP 判定。仅填写实际反向代理的地址范围，推荐使用单地址 /32 或 /128。代理必须覆盖或安全追加所选请求头，不能直接透传客户端提交的同名字段。留空时忽略所有转发头；禁止配置 0.0.0.0/0 或 ::/0。") }}</span>
          </div>

          <div class="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <div class="space-y-3">
              <fieldset class="fieldset min-w-0 w-full">
                <legend class="fieldset-legend"><label :for="`${formFieldId}-1`">{{ tr("客户端 IP 请求头") }}</label></legend>
                <template v-if="editingTrustedProxy">
                  <select :id="`${formFieldId}-1`" v-model="trustedProxySettings.clientIpHeaderMode" class="select select-bordered w-full">
                    <option value="x-forwarded-for">X-Forwarded-For</option>
                    <option value="forwarded">Forwarded（RFC 7239）</option>
                    <option
                      v-if="trustedProxyLimits.supportsCustomHeader || trustedProxySettings.clientIpHeaderMode === 'custom'"
                      value="custom"
                    > {{ tr("自定义请求头") }} </option>
                  </select>
                  <span class="label text-wrap text-xs opacity-60">{{ tr("只解析选中的一种请求头，避免不同代理头之间产生歧义。") }}</span>
                </template>
                <div v-else :id="`${formFieldId}-1`" class="flex min-h-10 w-full items-center rounded-field bg-base-200 px-3 py-2 font-mono text-sm break-all">{{ trustedProxyHeaderLabel }}</div>
              </fieldset>

              <fieldset v-if="editingTrustedProxy && trustedProxySettings.clientIpHeaderMode === 'custom'" class="fieldset min-w-0 w-full">
                <legend class="fieldset-legend"><label :for="`${formFieldId}-2`">{{ tr("自定义请求头名称") }}</label></legend>
                <input :id="`${formFieldId}-2`"
                  v-model="trustedProxySettings.customClientIpHeader"
                  type="text"
                  class="input input-bordered w-full font-mono"
                  :class="{ 'input-error': customClientIpHeaderError }"
                  :placeholder="tr(&quot;例如: X-Real-IP&quot;)"
                  :maxlength="trustedProxyLimits.maximumHeaderNameLength"
                  autocomplete="off"
                  spellcheck="false"
                />
                <span
                  class="label text-wrap text-xs"
                  :class="customClientIpHeaderError ? 'text-error' : 'opacity-60'"
                >
                  {{ customClientIpHeaderError || tr("支持单个 IP 或逗号分隔的 IP 代理链，例如 CF-Connecting-IP。") }}
                </span>
              </fieldset>
            </div>

            <fieldset class="fieldset min-w-0 w-full lg:col-span-2">
              <legend class="fieldset-legend"><label for="setting-trustedproxysettings-trustedproxycidrstext">{{ tr("可信代理 CIDR") }}</label></legend>
              <template v-if="editingTrustedProxy">
                <GroupValueInput v-model="trustedProxySettings.trustedProxyCidrsText" kind="ip" input-id="setting-trustedproxysettings-trustedproxycidrstext" :maximum="trustedProxyLimits.maximumCidrs" :disabled="savingTrustedProxySettings" @pending="proxyPending += $event" />
                <span class="label text-wrap text-xs opacity-60"> {{ tr("每行一条，也可使用逗号分隔；当前") }} {{ trustedProxyCidrs.length }}/{{ trustedProxyLimits.maximumCidrs }} {{ tr("条。") }} </span>
              </template>
              <div v-else id="setting-trustedproxysettings-trustedproxycidrstext" class="flex min-h-10 w-full flex-wrap items-center gap-2 rounded-field bg-base-200 px-3 py-2 text-sm">
                <template v-if="trustedProxyCidrs.length">
                  <span v-for="cidr in trustedProxyCidrs" :key="cidr" class="badge badge-ghost h-auto max-w-full py-1 font-mono break-all">{{ cidr }}</span>
                </template>
                <span v-else class="opacity-65">{{ tr("未配置（忽略所有转发头）") }}</span>
              </div>
            </fieldset>
          </div>

          <div v-if="editingTrustedProxy" class="rounded-lg bg-base-200/60 p-3 text-xs leading-5 opacity-75"> {{ tr("服务端在请求入口统一解析一次来源 IP：先验证 TCP 直连地址是否属于可信代理，再从右向左剥离代理链并选择第一个非可信地址。自定义请求头按裸 IP 或逗号分隔的 IP 链解析；Forwarded 按 RFC 7239 的 for 参数解析。未命中可信 CIDR、请求头缺失、格式错误或整条链均为可信地址时，都会安全回退到 TCP 对端地址。") }} </div>

          <div v-if="editingTrustedProxy">
            <button
              type="button"
              class="btn rounded-lg btn-neutral btn-sm"
              :disabled="!showTrustedProxySave || loadingTrustedProxySettings || savingTrustedProxySettings"
              @click="saveTrustedProxySettings"
            >
              <span v-if="savingTrustedProxySettings" class="loading loading-spinner loading-xs"></span>
              {{ savingTrustedProxySettings ? tr("保存中") : tr("保存配置") }}
            </button>
          </div>
        </fieldset>
      </div>

      <div class="card bg-base-100 card-border border-base-300 p-4">
        <div class="mb-3 flex flex-wrap items-start justify-between gap-3 border-b border-base-300 pb-3">
          <div>
            <h3 class="font-semibold">{{ tr("会话策略") }}</h3>
            <p class="mt-1 text-xs opacity-60">{{ tr("控制用户登录后的会话有效期与停留在系统标签页内的自动保活延长策略。") }}</p>
          </div>
          <button
            type="button"
            class="btn btn-ghost btn-sm"
            :disabled="loadingSessionSettings || savingSessionSettings"
            @click="toggleSessionEdit"
          >
            <CircleX v-if="editingSession" :size="15" aria-hidden="true" />
            <SquarePen v-else :size="15" aria-hidden="true" />
            {{ tr(editingSession ? "取消编辑" : "编辑配置") }}
          </button>
        </div>

        <div v-if="loadingSessionSettings" class="flex items-center gap-2 py-3 text-sm opacity-60">
          <span class="loading loading-spinner loading-sm"></span> {{ tr("正在读取会话策略...") }} </div>

        <fieldset v-else :disabled="savingSessionSettings" class="space-y-4">
          <div class="grid grid-cols-1 items-start gap-4 md:grid-cols-2">
            <fieldset class="fieldset min-w-0 w-full">
              <legend class="fieldset-legend"><label :for="`${formFieldId}-3`">{{ tr("登录会话最长有效期") }} <span class="text-xs opacity-60">{{ tr("（分钟）") }}</span></label></legend>
              <template v-if="editingSession">
                <input :id="`${formFieldId}-3`"
                  v-model.number="sessionSettings.sessionTtlMinutes"
                  type="number"
                  :min="sessionLimits.minimumMinutes"
                  :max="sessionLimits.maximumMinutes"
                  step="1"
                  class="input input-bordered w-full"
                  placeholder="45"
                  @blur="normalizeSessionTtl"
                />
                <span class="label text-wrap text-xs opacity-60"> {{ tr("允许") }} {{ sessionLimits.minimumMinutes }}-{{ sessionLimits.maximumMinutes }} {{ tr("分钟，仅影响新登录会话。") }} </span>
              </template>
              <div v-else :id="`${formFieldId}-3`" class="flex min-h-10 w-full items-center rounded-field bg-base-200 px-3 py-2 font-mono text-sm tabular-nums">{{ sessionSettings.sessionTtlMinutes }} {{ tr("分钟") }}</div>
            </fieldset>

            <fieldset class="fieldset min-w-0 w-full">
              <legend class="fieldset-legend flex w-full items-center justify-between gap-2">
                <label :for="`${formFieldId}-keepalive`">{{ tr("保活延长会话有效期") }}</label>
                <span class="badge badge-ghost badge-sm font-mono tabular-nums">
                  {{ sessionSettings.keepaliveMaxMinutes === 0 ? tr("已关闭（0 分钟）") : tr("{0} 分钟", [sessionSettings.keepaliveMaxMinutes]) }}
                </span>
              </legend>
              <template v-if="editingSession">
                <div class="pt-1">
                  <input
                    :id="`${formFieldId}-keepalive`"
                    v-model.number="sessionSettings.keepaliveMaxMinutes"
                    type="range"
                    :min="sessionLimits.keepaliveMinimumMinutes"
                    :max="sessionLimits.keepaliveMaximumMinutes"
                    :step="sessionLimits.keepaliveStepMinutes"
                    class="range range-neutral w-full"
                    @change="normalizeKeepaliveMinutes"
                  />
                  <div class="mt-1.5 flex justify-between px-1 font-mono text-[11px] opacity-60 tabular-nums">
                    <span v-for="tick in keepaliveRangeTicks" :key="tick">{{ tick }}</span>
                  </div>
                </div>
                <span class="label text-wrap text-xs opacity-60">
                  {{ tr("默认 0 分钟（关闭）。用户停留在系统标签页内且会话即将到期时自动保活，每次延长 {0} 分钟，最多延长 {1} 分钟。", [sessionLimits.keepaliveIncrementMinutes, sessionLimits.keepaliveMaximumMinutes]) }}
                </span>
              </template>
              <div v-else :id="`${formFieldId}-keepalive`" class="flex min-h-10 w-full items-center rounded-field bg-base-200 px-3 py-2 text-sm tabular-nums">
                {{ sessionSettings.keepaliveMaxMinutes === 0
                  ? tr("已关闭（0 分钟）")
                  : tr("最多延长 {0} 分钟（每次延长 {1} 分钟）", [sessionSettings.keepaliveMaxMinutes, sessionLimits.keepaliveIncrementMinutes]) }}
              </div>
            </fieldset>
          </div>

          <label v-if="editingSession" class="flex cursor-pointer items-start gap-3 rounded-lg bg-base-200/60 p-3">
            <input v-model="sessionSettings.invalidateOtherSessions" type="checkbox" class="checkbox rounded-md mt-0.5" />
            <span class="text-sm">
              <span class="font-medium block">{{ tr("保存后注销其他现有会话") }}</span>
              <span class="text-xs opacity-60">{{ tr("保留当前管理员会话，其余用户需要重新登录。") }}</span>
            </span>
          </label>

          <div v-if="editingSession">
            <button
              type="button"
              class="btn rounded-lg btn-neutral btn-sm"
              :disabled="!showSessionSave || loadingSessionSettings || savingSessionSettings"
              @click="saveSessionSettings"
            >
              <span v-if="savingSessionSettings" class="loading loading-spinner loading-xs"></span>
              {{ savingSessionSettings ? tr("保存中") : tr("保存配置") }}
            </button>
          </div>
        </fieldset>
      </div>

      <div class="card bg-base-100 card-border border-base-300 p-4">
        <div class="mb-3 flex flex-wrap items-start justify-between gap-3 border-b border-base-300 pb-3">
          <div>
            <h3 class="font-semibold">{{ tr("系统安全") }}</h3>
            <p class="mt-1 text-xs opacity-60">{{ tr("配置密码登录连续失败后的临时锁定策略与连接安全限制。") }}</p>
          </div>
          <button
            type="button"
            class="btn btn-ghost btn-sm"
            :disabled="loadingSecurityConfig || savingSecurityConfig"
            @click="toggleSecurityEdit"
          >
            <CircleX v-if="editingSecurity" :size="15" aria-hidden="true" />
            <SquarePen v-else :size="15" aria-hidden="true" />
            {{ tr(editingSecurity ? "取消编辑" : "编辑配置") }}
          </button>
        </div>

        <div v-if="loadingSecurityConfig" class="flex items-center gap-2 py-3 text-sm opacity-60">
          <span class="loading loading-spinner loading-sm"></span> {{ tr("正在读取安全策略...") }}
        </div>

        <fieldset v-else :disabled="savingSecurityConfig" class="space-y-4">
          <div class="grid grid-cols-1 gap-4 md:grid-cols-2">
            <fieldset class="fieldset min-w-0 w-full">
              <legend class="fieldset-legend"><label :for="`${formFieldId}-4`">{{ tr("限制登录错误次数") }}</label></legend>
              <template v-if="editingSecurity">
                <input :id="`${formFieldId}-4`"
                  v-model.number="securityConfig.maxLoginRetries"
                  type="number"
                  :min="securityLimits.minimumRetries"
                  :max="securityLimits.maximumRetries"
                  step="1"
                  class="input input-bordered w-full"
                  @blur="clampLoginRetries"
                  @input="clampLoginRetries"
                />
                <span class="label text-wrap text-xs opacity-60">{{ tr("仅允许输入 1-4 的整数，默认 3") }}</span>
              </template>
              <div v-else :id="`${formFieldId}-4`" class="flex min-h-10 w-full items-center rounded-field bg-base-200 px-3 py-2 font-mono text-sm tabular-nums">{{ securityConfig.maxLoginRetries }} {{ tr("次") }}</div>
            </fieldset>

            <fieldset class="fieldset min-w-0 w-full">
              <legend class="fieldset-legend"><label :for="`${formFieldId}-5`">{{ tr("锁定时间") }} <span class="text-xs opacity-60">{{ tr("（分钟）") }}</span></label></legend>
              <template v-if="editingSecurity">
                <input :id="`${formFieldId}-5`"
                  v-model.number="securityConfig.lockMinutes"
                  type="number"
                  :min="securityLimits.minimumLockMinutes"
                  :max="securityLimits.maximumLockMinutes"
                  step="1"
                  class="input input-bordered w-full"
                  :placeholder="tr(&quot;例如: 30&quot;)"
                  @blur="normalizeLockMinutes"
                  @input="normalizeLockMinutes"
                />
                <span class="label text-wrap text-xs opacity-60">{{ tr("允许 {0}-{1} 分钟，连续登录失败达到上限后自动临时锁定账号。", [securityLimits.minimumLockMinutes, securityLimits.maximumLockMinutes]) }}</span>
              </template>
              <div v-else :id="`${formFieldId}-5`" class="flex min-h-10 w-full items-center rounded-field bg-base-200 px-3 py-2 font-mono text-sm tabular-nums">{{ securityConfig.lockMinutes }} {{ tr("分钟") }}</div>
            </fieldset>

            <fieldset class="fieldset min-w-0 w-full">
              <legend class="fieldset-legend"><label :for="`${formFieldId}-6`">{{ tr("请求速率限制（API 路径）") }}</label></legend>
              <template v-if="editingSecurity">
                <input :id="`${formFieldId}-6`"
                  v-model.number="securityConfig.apiRateLimit"
                  type="number"
                  min="0"
                  step="1"
                  class="input input-bordered w-full"
                  placeholder="50"
                  @blur="normalizeRateLimit('apiRateLimit')"
                  @input="normalizeRateLimit('apiRateLimit')"
                />
                <span class="label text-wrap text-xs opacity-60">{{ tr("单位：次/秒，0 表示不限制") }}</span>
              </template>
              <div v-else :id="`${formFieldId}-6`" class="flex min-h-10 w-full items-center rounded-field bg-base-200 px-3 py-2 font-mono text-sm tabular-nums">{{ securityConfig.apiRateLimit === 0 ? tr("不限（0）") : `${securityConfig.apiRateLimit} / s` }}</div>
            </fieldset>

            <fieldset class="fieldset min-w-0 w-full">
              <legend class="fieldset-legend"><label :for="`${formFieldId}-7`">{{ tr("请求速率限制（普通页面）") }}</label></legend>
              <template v-if="editingSecurity">
                <input :id="`${formFieldId}-7`"
                  v-model.number="securityConfig.pageRateLimit"
                  type="number"
                  min="0"
                  step="1"
                  class="input input-bordered w-full"
                  placeholder="50"
                  @blur="normalizeRateLimit('pageRateLimit')"
                  @input="normalizeRateLimit('pageRateLimit')"
                />
                <span class="label text-wrap text-xs opacity-60">{{ tr("单位：次/秒，0 表示不限制") }}</span>
              </template>
              <div v-else :id="`${formFieldId}-7`" class="flex min-h-10 w-full items-center rounded-field bg-base-200 px-3 py-2 font-mono text-sm tabular-nums">{{ securityConfig.pageRateLimit === 0 ? tr("不限（0）") : `${securityConfig.pageRateLimit} / s` }}</div>
            </fieldset>
          </div>

          <div v-if="editingSecurity">
            <button
              type="button"
              class="btn rounded-lg btn-neutral btn-sm"
              :disabled="!showSecuritySave || savingSecurityConfig"
              @click="saveSecurityConfig"
            >
              <span v-if="savingSecurityConfig" class="loading loading-spinner loading-xs"></span>
              {{ savingSecurityConfig ? tr("保存中") : tr("保存配置") }}
            </button>
          </div>
        </fieldset>
        <div v-if="isAdmin" class="mt-4 border-t border-base-300 pt-4">
          <SseConnectionSettings ref="sseSettings" @dirty="sseDirty = $event" />
        </div>
      </div>

      <div v-if="isAdmin" class="card bg-base-100 card-border border-base-300 p-4">
        <h3 class="font-semibold">{{ tr("登录保护") }}</h3>
        <p class="mt-2 text-sm opacity-60">{{ tr("配置可选人机验证、允许域名与验证密钥，保护新的密码登录。") }}</p>
        <router-link class="btn btn-neutral btn-sm mt-4 w-fit" to="/setting/human-verification">{{ tr("管理登录保护") }}</router-link>
      </div>
      <div v-if="isAdmin" class="card bg-base-100 card-border border-base-300 p-4">
        <h3 class="font-semibold">{{ tr("网站分析") }}</h3>
        <p class="mt-2 text-sm opacity-60">{{ tr("配置前端注入的 Umami、Rybbit 或自定义网站分析脚本，并自动联动 CSP 策略。") }}</p>
        <router-link class="btn btn-neutral btn-sm mt-4 w-fit" to="/setting/web-analytics">{{ tr("管理网站分析") }}</router-link>
      </div>
      <div class="card bg-base-100 card-border border-base-300 p-4">
        <h3 class="font-semibold">{{ tr("通知渠道") }}</h3>
        <p class="mt-2 text-sm opacity-60">{{ tr("邮件、飞书、Telegram 的配置、启停和通知类型订阅已统一到通知渠道页面，可选择一种或同时开启。") }}</p>
        <router-link class="btn btn-neutral btn-sm mt-4 w-fit" to="/setting/notifications">{{ tr("管理通知渠道") }}</router-link>
      </div>
    </div>
  </div>
</template>
