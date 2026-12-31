<script setup>
import { computed, onMounted, ref } from 'vue'
import { tr } from '../i18n/index.js'
import AppAlert from '@/components/AppAlert.vue'
import ConfirmDialog from '@/components/ConfirmDialog.vue'
import ServiceProtocolPicker from '@/components/ServiceProtocolPicker.vue'
import { useUnsavedChanges } from '@/composables/useUnsavedChanges'
import http from '@/utils/http'
import {
  BUILTIN_DEFAULTABLE_PROFILES,
  customProfileId,
  customProfileValue,
  isCustomProfileValue,
  protocolTypeLabel,
  scanProfileLabel
} from '@/utils/scanProfiles'
import {
  defaultUdpServiceValues,
  tcpServiceChoices,
  udpServices
} from '@/utils/serviceDetection'

const allTcpValues = tcpServiceChoices.map(item => item.value)
const portPattern = /^((6553[0-5]|655[0-2]\d|65[0-4]\d{2}|6[0-4]\d{3}|[1-5]\d{4}|[1-9]\d{0,3})(-(6553[0-5]|655[0-2]\d|65[0-4]\d{2}|6[0-4]\d{3}|[1-5]\d{4}|[1-9]\d{0,3}))?)(,((6553[0-5]|655[0-2]\d|65[0-4]\d{2}|6[0-4]\d{3}|[1-5]\d{4}|[1-9]\d{0,3})(-(6553[0-5]|655[0-2]\d|65[0-4]\d{2}|6[0-4]\d{3}|[1-5]\d{4}|[1-9]\d{0,3}))?))*$/

const alerts = ref([])
const defaultScanProfile = ref('port_only')
const savedScanProfile = ref('port_only')
const customProfiles = ref([])
const savedCustomProfiles = ref('[]')
const loading = ref(false)
const saving = ref(false)

const editorOpen = ref(false)
const editingIndex = ref(-1)
const editor = ref(emptyEditor())

function emptyEditor() {
  return {
    id: '',
    name: '',
    description: '',
    baseProfile: 'service_inventory',
    protocolType: 'tcp',
    tcpServices: [...allTcpValues],
    udpServices: [...defaultUdpServiceValues],
    ports: '',
    udpPorts: '',
    skipOpenTcp: true,
    webContentEnabled: true
  }
}

function serializeCustomProfiles(list) {
  return JSON.stringify(list.map(item => ({
    id: item.id || '',
    name: item.name,
    description: item.description || '',
    baseProfile: item.baseProfile,
    protocolType: item.protocolType,
    tcpServices: item.tcpServices || [],
    udpServices: item.udpServices || [],
    ports: item.ports || '',
    udpPorts: item.udpPorts || '',
    skipOpenTcp: item.skipOpenTcp !== false,
    webContentEnabled: item.webContentEnabled !== false
  })))
}

const hasUnsavedChanges = computed(() => (
  defaultScanProfile.value !== savedScanProfile.value
  || serializeCustomProfiles(customProfiles.value) !== savedCustomProfiles.value
))

const editorSupportsUdpOnly = computed(() => editor.value.baseProfile === 'service_inventory')
const editorSupportsBoth = computed(() => ['service_inventory', 'full_scan'].includes(editor.value.baseProfile))
const editorShowsTcpServices = computed(() => (
  editor.value.protocolType !== 'udp' && ['service_inventory', 'full_scan'].includes(editor.value.baseProfile)
))
const editorShowsWebContent = computed(() => (
  editor.value.protocolType !== 'udp' && ['service_inventory', 'vulnerability_scan', 'full_scan'].includes(editor.value.baseProfile)
))
const editorShowsUdpServices = computed(() => editor.value.protocolType !== 'tcp')

function onEditorBaseProfileChange() {
  if (editor.value.baseProfile === 'port_only' || editor.value.baseProfile === 'vulnerability_scan') {
    editor.value.protocolType = 'tcp'
  } else if (editor.value.baseProfile === 'full_scan' && editor.value.protocolType === 'udp') {
    editor.value.protocolType = 'both'
  }
}

function onEditorProtocolTypeChange(nextType) {
  editor.value.protocolType = nextType
  if (nextType === 'udp') {
    editor.value.baseProfile = 'service_inventory'
  } else if (nextType === 'both' && !['service_inventory', 'full_scan'].includes(editor.value.baseProfile)) {
    editor.value.baseProfile = 'service_inventory'
  }
  if (nextType !== 'tcp' && editor.value.udpServices.length === 0) {
    editor.value.udpServices = [...defaultUdpServiceValues]
  }
  if (nextType !== 'udp' && editor.value.tcpServices.length === 0) {
    editor.value.tcpServices = [...allTcpValues]
  }
}

function pushAlert(type, title, description = '', timeout = 7000) {
  alerts.value.unshift({ id: crypto.randomUUID(), type, title, description, timeout })
}

function closeAlert(id) {
  alerts.value = alerts.value.filter(alert => alert.id !== id)
}

function applySettings(data) {
  const incomingCustom = Array.isArray(data?.customProfiles) ? data.customProfiles : []
  customProfiles.value = incomingCustom.map(item => ({
    id: item.id || '',
    name: item.name || '',
    description: item.description || '',
    baseProfile: item.baseProfile || 'service_inventory',
    protocolType: item.protocolType || 'tcp',
    tcpServices: Array.isArray(item.tcpServices) ? [...item.tcpServices] : [],
    udpServices: Array.isArray(item.udpServices) ? [...item.udpServices] : [],
    ports: item.ports || '',
    udpPorts: item.udpPorts || '',
    skipOpenTcp: item.skipOpenTcp !== false,
    webContentEnabled: item.webContentEnabled !== false
  }))
  savedCustomProfiles.value = serializeCustomProfiles(customProfiles.value)

  const rawDefault = data?.defaultScanProfile
  const isBuiltin = BUILTIN_DEFAULTABLE_PROFILES.some(item => item.value === rawDefault)
  const isCustom = isCustomProfileValue(rawDefault)
    && customProfiles.value.some(item => item.id === customProfileId(rawDefault))
  const profile = (isBuiltin || isCustom) ? rawDefault : 'port_only'
  defaultScanProfile.value = profile
  savedScanProfile.value = profile
}

function openCreateEditor() {
  editingIndex.value = -1
  editor.value = emptyEditor()
  editorOpen.value = true
}

function openEditEditor(index) {
  const item = customProfiles.value[index]
  if (!item) return
  editingIndex.value = index
  editor.value = {
    id: item.id,
    name: item.name,
    description: item.description || '',
    baseProfile: item.baseProfile,
    protocolType: item.protocolType,
    tcpServices: item.tcpServices?.length ? [...item.tcpServices] : [...allTcpValues],
    udpServices: item.udpServices?.length ? [...item.udpServices] : [...defaultUdpServiceValues],
    ports: item.ports || '',
    udpPorts: item.udpPorts || '',
    skipOpenTcp: item.skipOpenTcp !== false,
    webContentEnabled: item.webContentEnabled !== false
  }
  editorOpen.value = true
}

function cancelEditor() {
  editorOpen.value = false
  editingIndex.value = -1
}

function isValidPortExpr(expr) {
  const trimmed = expr.trim().replace(/\s+/g, '')
  if (!trimmed) return true
  if (!portPattern.test(trimmed)) return false
  return trimmed.split(',').every(segment => {
    const [start, end = start] = segment.split('-').map(Number)
    return start <= end
  })
}

function applyEditor() {
  const name = editor.value.name.trim()
  if (!name || [...name].length > 64) {
    pushAlert('warning', tr('模式名称无效'), tr('自定义模式名称须为 1 至 64 个字符。'))
    return
  }
  const duplicate = customProfiles.value.some(
    (item, idx) => idx !== editingIndex.value && item.name.trim().toLowerCase() === name.toLowerCase()
  )
  if (duplicate) {
    pushAlert('warning', tr('模式名称重复'), tr('已存在同名的自定义扫描模式。'))
    return
  }
  if (editorShowsTcpServices.value && editor.value.tcpServices.length === 0) {
    pushAlert('warning', tr('请选择 TCP 服务'), tr('至少选择一种 TCP 服务类型。'))
    return
  }
  if (editorShowsUdpServices.value && editor.value.udpServices.length === 0) {
    pushAlert('warning', tr('请选择 UDP 服务'), tr('启用 UDP 时至少选择一种 UDP 服务类型。'))
    return
  }
  if (!isValidPortExpr(editor.value.ports)) {
    pushAlert('warning', tr('端口表达式无效'), tr('请输入合法的端口或端口范围，例如 80,443,8000-8080。'))
    return
  }
  if (editor.value.protocolType === 'both' && !isValidPortExpr(editor.value.udpPorts)) {
    pushAlert('warning', tr('独立 UDP 端口无效'), tr('请输入合法的 UDP 端口或端口范围。'))
    return
  }

  const id = editor.value.id || `custom-${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`
  const normalizedTcp = !editorShowsTcpServices.value || editor.value.tcpServices.length === allTcpValues.length
    ? []
    : [...editor.value.tcpServices]
  const normalizedUdp = editorShowsUdpServices.value ? [...editor.value.udpServices] : []
  const record = {
    id,
    name,
    description: editor.value.description.trim(),
    baseProfile: editor.value.baseProfile,
    protocolType: editor.value.protocolType,
    tcpServices: normalizedTcp,
    udpServices: normalizedUdp,
    ports: editor.value.ports.trim().replace(/\s+/g, ''),
    udpPorts: editor.value.protocolType === 'both' ? editor.value.udpPorts.trim().replace(/\s+/g, '') : '',
    skipOpenTcp: editor.value.skipOpenTcp,
    webContentEnabled: editor.value.webContentEnabled
  }
  if (editingIndex.value >= 0) {
    customProfiles.value.splice(editingIndex.value, 1, record)
  } else {
    customProfiles.value.push(record)
  }
  editorOpen.value = false
  editingIndex.value = -1
}

function removeCustomProfile(index) {
  const removed = customProfiles.value[index]
  if (!removed) return
  customProfiles.value.splice(index, 1)
  if (defaultScanProfile.value === customProfileValue(removed.id)) {
    defaultScanProfile.value = 'port_only'
  }
}

function customProfileSummary(item) {
  const parts = [
    scanProfileLabel(item.baseProfile),
    protocolTypeLabel(item.protocolType)
  ]
  if (item.protocolType !== 'udp' && ['service_inventory', 'full_scan'].includes(item.baseProfile)) {
    parts.push(item.tcpServices?.length
      ? tr('TCP {0} 项', [item.tcpServices.length])
      : tr('TCP 自动全量'))
  }
  if (item.protocolType !== 'tcp') {
    parts.push(tr('UDP {0} 项', [item.udpServices?.length || 0]))
  }
  if (item.ports) {
    parts.push(tr('端口 {0}', [item.ports]))
  }
  return parts.join(' · ')
}

async function fetchSettings() {
  loading.value = true
  try {
    const response = await http.get('/api/config/scan')
    applySettings(response.data?.data)
  } catch (error) {
    console.error('load scan settings failed', error)
    pushAlert('error', tr('扫描设置加载失败'), tr('请检查网络连接或服务器运行状态。'))
  } finally {
    loading.value = false
  }
}

async function saveSettings() {
  if (saving.value || !hasUnsavedChanges.value) return false
  saving.value = true
  try {
    const response = await http.post('/api/config/scan', {
      defaultScanProfile: defaultScanProfile.value,
      customProfiles: customProfiles.value
    })
    applySettings(response.data?.data)
    pushAlert('success', tr('扫描设置已保存'), tr('默认扫描模式与自定义模式配置已生效。'))
    return true
  } catch (error) {
    console.error('save scan settings failed', error)
    pushAlert('error', tr('扫描设置保存失败'), error.response?.data?.message || tr('请稍后重试。'))
    return false
  } finally {
    saving.value = false
  }
}

const confirmDialog = ref(null)
useUnsavedChanges(hasUnsavedChanges, saveSettings, confirmDialog)
onMounted(fetchSettings)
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

  <div class="page-shell space-y-4">
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h1 class="page-title">{{ tr("扫描设置") }}</h1>
        <p class="text-xs opacity-60">{{ tr("配置系统默认扫描模式，以及可在创建任务时直接复用的自定义扫描模式。") }}</p>
      </div>
      <button
        class="btn btn-neutral btn-sm rounded-lg"
        :class="hasUnsavedChanges ? 'visible' : 'invisible'"
        :disabled="!hasUnsavedChanges || loading || saving"
        @click="saveSettings"
      >
        <span v-if="saving" class="loading loading-spinner loading-xs"></span>
        {{ saving ? tr("保存中") : tr("保存更改") }}
      </button>
    </div>

    <div class="card bg-base-100 card-border border-base-300 p-4">
      <div class="mb-3">
        <h3 class="font-semibold">{{ tr("系统默认扫描模式") }}</h3>
        <p class="mt-1 text-xs opacity-60">{{ tr("设置只影响之后创建的任务，已进入队列的任务不会改变。支持全部、漏洞扫描、仅端口、服务识别以及已保存的自定义模式。") }}</p>
      </div>

      <div v-if="loading" class="flex items-center gap-2 py-3 text-sm opacity-60">
        <span class="loading loading-spinner loading-sm"></span> {{ tr("正在读取扫描设置...") }}
      </div>

      <fieldset v-else :disabled="saving" class="space-y-3">
        <div class="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          <label
            v-for="profile in BUILTIN_DEFAULTABLE_PROFILES"
            :key="profile.value"
            class="flex cursor-pointer items-start gap-3 rounded-lg border border-base-300 bg-base-200/40 p-4"
            :class="defaultScanProfile === profile.value ? 'border-base-content/60 bg-base-content/5' : ''"
          >
            <input v-model="defaultScanProfile" class="radio radio-sm mt-0.5" type="radio" :value="profile.value" />
            <span>
              <span class="block font-medium">{{ profile.title }}</span>
              <span class="mt-1 block text-xs leading-5 opacity-60">{{ profile.description }}</span>
            </span>
          </label>
        </div>

        <div v-if="customProfiles.length > 0" class="pt-1">
          <div class="mb-2 text-xs font-medium opacity-70">{{ tr("自定义模式（可设为默认）") }}</div>
          <div class="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            <label
              v-for="item in customProfiles"
              :key="item.id"
              class="flex cursor-pointer items-start gap-3 rounded-lg border border-base-300 bg-base-200/40 p-3.5"
              :class="defaultScanProfile === customProfileValue(item.id) ? 'border-base-content/60 bg-base-content/5' : ''"
            >
              <input
                v-model="defaultScanProfile"
                class="radio radio-sm mt-0.5"
                type="radio"
                :value="customProfileValue(item.id)"
              />
              <span class="min-w-0">
                <span class="flex flex-wrap items-center gap-1.5 font-medium">
                  <span class="truncate">{{ item.name }}</span>
                  <span class="badge badge-outline badge-xs">{{ protocolTypeLabel(item.protocolType) }}</span>
                </span>
                <span class="mt-1 block text-xs opacity-60">{{ customProfileSummary(item) }}</span>
              </span>
            </label>
          </div>
        </div>
      </fieldset>
    </div>

    <div class="card bg-base-100 card-border border-base-300 p-4">
      <div class="mb-3 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 class="font-semibold">{{ tr("自定义扫描模式") }}</h3>
          <p class="mt-1 text-xs opacity-60">{{ tr("按场景预设基础模式、协议类型（TCP / UDP / 同时选择）与具体服务协议，创建任务时可直接选用。") }}</p>
        </div>
        <button
          type="button"
          class="btn btn-outline btn-sm rounded-lg"
          :disabled="loading || saving || customProfiles.length >= 32"
          @click="openCreateEditor"
        >
          {{ tr("添加自定义模式") }}
        </button>
      </div>

      <div v-if="!loading && customProfiles.length === 0 && !editorOpen" class="rounded-lg border border-dashed border-base-300 p-6 text-center text-xs opacity-60">
        {{ tr("尚未添加自定义扫描模式。点击右上角“添加自定义模式”即可配置 TCP/UDP 协议与服务组合。") }}
      </div>

      <div v-if="customProfiles.length > 0" class="space-y-2">
        <div
          v-for="(item, index) in customProfiles"
          :key="item.id"
          class="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-base-300 bg-base-200/30 p-3"
        >
          <div class="min-w-0 flex-1">
            <div class="flex flex-wrap items-center gap-2">
              <span class="font-medium">{{ item.name }}</span>
              <span class="badge badge-ghost badge-xs">{{ scanProfileLabel(item.baseProfile) }}</span>
              <span class="badge badge-outline badge-xs">{{ protocolTypeLabel(item.protocolType) }}</span>
              <span v-if="defaultScanProfile === customProfileValue(item.id)" class="badge badge-neutral badge-xs">{{ tr("当前默认") }}</span>
            </div>
            <p class="mt-1 text-xs opacity-60">{{ customProfileSummary(item) }}</p>
            <p v-if="item.description" class="mt-0.5 text-xs opacity-70">{{ item.description }}</p>
          </div>
          <div class="flex items-center gap-1.5">
            <button type="button" class="btn btn-ghost btn-xs" :disabled="saving" @click="openEditEditor(index)">
              {{ tr("编辑") }}
            </button>
            <button type="button" class="btn btn-ghost btn-xs text-error" :disabled="saving" @click="removeCustomProfile(index)">
              {{ tr("删除") }}
            </button>
          </div>
        </div>
      </div>

      <div v-if="editorOpen" class="mt-4 space-y-4 rounded-lg border border-base-300 bg-base-200/40 p-4">
        <div class="flex items-center justify-between gap-2">
          <h4 class="text-sm font-semibold">
            {{ editingIndex >= 0 ? tr("编辑自定义模式") : tr("新增自定义模式") }}
          </h4>
          <button type="button" class="btn btn-ghost btn-xs" @click="cancelEditor">{{ tr("取消") }}</button>
        </div>

        <div class="grid gap-3 md:grid-cols-2">
          <fieldset class="fieldset">
            <legend class="fieldset-legend">{{ tr("模式名称") }}</legend>
            <input v-model="editor.name" type="text" maxlength="64" class="input input-sm w-full" :placeholder="tr('例如：Web 资产快扫 / 工控专项')" />
          </fieldset>
          <fieldset class="fieldset">
            <legend class="fieldset-legend">{{ tr("模式说明（可选）") }}</legend>
            <input v-model="editor.description" type="text" maxlength="256" class="input input-sm w-full" :placeholder="tr('简述适用场景与探测范围')" />
          </fieldset>
        </div>

        <div class="grid gap-3 md:grid-cols-2">
          <fieldset class="fieldset">
            <legend class="fieldset-legend">{{ tr("基础扫描模式") }}</legend>
            <select v-model="editor.baseProfile" class="select select-sm w-full" @change="onEditorBaseProfileChange">
              <option v-for="profile in BUILTIN_DEFAULTABLE_PROFILES" :key="profile.value" :value="profile.value">
                {{ profile.title }}
              </option>
            </select>
          </fieldset>

          <fieldset class="fieldset">
            <legend class="fieldset-legend">{{ tr("协议类型") }}</legend>
            <div class="join w-full">
              <button
                type="button"
                class="btn btn-sm join-item flex-1"
                :class="editor.protocolType === 'tcp' ? 'btn-neutral' : 'btn-outline'"
                @click="onEditorProtocolTypeChange('tcp')"
              >
                TCP
              </button>
              <button
                type="button"
                class="btn btn-sm join-item flex-1"
                :class="editor.protocolType === 'udp' ? 'btn-neutral' : 'btn-outline'"
                @click="onEditorProtocolTypeChange('udp')"
              >
                UDP
              </button>
              <button
                type="button"
                class="btn btn-sm join-item flex-1"
                :class="editor.protocolType === 'both' ? 'btn-neutral' : 'btn-outline'"
                @click="onEditorProtocolTypeChange('both')"
              >
                {{ tr("TCP + UDP") }}
              </button>
            </div>
            <p class="mt-1 text-xs opacity-60">
              <template v-if="editor.protocolType === 'udp'">
                {{ tr("仅 UDP 将使用 UDP 服务识别引擎（基础模式自动切换为服务识别）。") }}
              </template>
              <template v-else-if="editor.protocolType === 'both'">
                {{ tr("同时探测 TCP 与 UDP 服务（适用于服务识别或全部模式）。") }}
              </template>
              <template v-else-if="!editorSupportsBoth && !editorSupportsUdpOnly">
                {{ tr("当前基础模式默认仅使用 TCP；切换为 UDP 或 TCP+UDP 将自动调整基础模式。") }}
              </template>
              <template v-else>
                {{ tr("仅执行 TCP 端口与服务识别。") }}
              </template>
            </p>
          </fieldset>
        </div>

        <div class="grid gap-3 md:grid-cols-2">
          <fieldset class="fieldset">
            <legend class="fieldset-legend">
              {{ editor.protocolType === 'udp' ? tr("默认 UDP 端口（可选）") : tr("默认目标端口（可选）") }}
            </legend>
            <input
              v-model="editor.ports"
              type="text"
              class="input input-sm w-full"
              :placeholder="tr('留空使用系统默认端口，例如 80,443,8080')"
            />
          </fieldset>
          <fieldset v-if="editor.protocolType === 'both'" class="fieldset">
            <legend class="fieldset-legend">{{ tr("独立 UDP 端口（可选）") }}</legend>
            <input
              v-model="editor.udpPorts"
              type="text"
              class="input input-sm w-full"
              :placeholder="tr('留空与上方端口共用，例如 53,161,443')"
            />
          </fieldset>
        </div>

        <div v-if="editorShowsTcpServices || editorShowsWebContent" class="space-y-2 rounded-lg bg-base-100 p-3">
          <template v-if="editorShowsTcpServices">
            <div class="text-xs font-semibold">{{ tr("TCP 服务类型") }}</div>
            <ServiceProtocolPicker
              v-model="editor.tcpServices"
              :items="tcpServiceChoices"
              :default-values="allTcpValues"
              :hint="tr('全选表示按节点策略自动识别全部 TCP 服务；部分勾选表示仅尝试所选服务。')"
            />
          </template>
          <label v-if="editorShowsWebContent" class="label cursor-pointer justify-start gap-2" :class="editorShowsTcpServices ? 'mt-1' : ''">
            <input v-model="editor.webContentEnabled" type="checkbox" class="checkbox checkbox-xs" />
            <span class="text-xs">{{ tr("抓取网页内容（favicon / JS / 正文）") }}</span>
          </label>
        </div>

        <div v-if="editorShowsUdpServices" class="space-y-2 rounded-lg bg-base-100 p-3">
          <div class="text-xs font-semibold">{{ tr("UDP 服务类型") }}</div>
          <ServiceProtocolPicker
            v-model="editor.udpServices"
            :items="udpServices"
            :default-values="defaultUdpServiceValues"
            :show-port="true"
            :hint="tr('默认全选全部 {0} 种 UDP 协议，可按需取消勾选。', [udpServices.length])"
          />
          <label v-if="editor.protocolType === 'both'" class="label mt-1 cursor-pointer justify-start gap-2">
            <input v-model="editor.skipOpenTcp" type="checkbox" class="checkbox checkbox-xs" />
            <span class="text-xs">{{ tr("TCP 已开放时跳过同端口 UDP") }}</span>
          </label>
        </div>

        <div class="flex justify-end gap-2 pt-2">
          <button type="button" class="btn btn-ghost btn-sm" @click="cancelEditor">{{ tr("取消") }}</button>
          <button type="button" class="btn btn-neutral btn-sm" @click="applyEditor">
            {{ editingIndex >= 0 ? tr("确认修改") : tr("添加到列表") }}
          </button>
        </div>
      </div>
    </div>
  </div>
</template>
