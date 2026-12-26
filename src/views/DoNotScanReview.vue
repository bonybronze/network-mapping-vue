<script setup>
import { computed, onMounted, ref } from 'vue'
import { Check, ExternalLink, Eye, Mail, RefreshCw, Save, Search, SlidersHorizontal, X } from '@lucide/vue'
import { tr } from '../i18n/index.js'
import { formatDateTime as formatSystemDateTime } from '../i18n/time.js'
import AppAlert from '@/components/AppAlert.vue'
import DeviceInfoBadge from '@/components/DeviceInfoBadge.vue'
import TablePagination from '@/components/TablePagination.vue'
import http from '@/utils/http'
import { deviceTypeLabel } from '@/utils/clientDevice.js'
import { requestStatusLabel, userTypeLabel } from '@/utils/doNotScan.js'

const PAGE_SIZE = 20

const activeStatus = ref('pending')
const searchQuery = ref('')
const page = ref(1)
const total = ref(0)
const counts = ref({ pending: 0, approved: 0, rejected: 0, all: 0 })
const items = ref([])
const loading = ref(false)
const actionLoading = ref(false)
const alerts = ref([])

const settingsLoading = ref(false)
const settingsSaving = ref(false)
const settingsForm = ref({ enabled: true, auto_send_email: false })
const savedSettings = ref({ enabled: true, auto_send_email: false })
const settingsRevision = ref(0)
const mailConfigured = ref(false)

const settingsDirty = computed(() => (
  settingsForm.value.enabled !== savedSettings.value.enabled
  || settingsForm.value.auto_send_email !== savedSettings.value.auto_send_email
))

const detailRecord = ref(null)
const reviewDialog = ref({
  open: false,
  action: 'approve',
  record: null,
  note: '',
})

const totalPages = computed(() => Math.max(1, Math.ceil(total.value / PAGE_SIZE)))

const statusTabs = computed(() => [
  { key: 'pending', label: tr('待审核'), count: counts.value.pending },
  { key: 'approved', label: tr('已通过'), count: counts.value.approved },
  { key: 'rejected', label: tr('已拒绝'), count: counts.value.rejected },
  { key: 'all', label: tr('全部'), count: counts.value.all },
])

function pushAlert(type, title, description = '', timeout = 6000) {
  alerts.value.unshift({ id: crypto.randomUUID(), type, title, description, timeout })
}

function closeAlert(id) {
  alerts.value = alerts.value.filter(item => item.id !== id)
}

function statusBadgeClass(status) {
  if (status === 'approved') return 'badge-success'
  if (status === 'rejected') return 'badge-error'
  return 'badge-warning'
}

function headerEntries(headers) {
  if (!headers || typeof headers !== 'object') return []
  return Object.entries(headers)
}

async function loadSettings() {
  settingsLoading.value = true
  try {
    const response = await http.get('/api/admin/do-not-scan/settings')
    const data = response.data?.data || {}
    const next = {
      enabled: data.enabled !== false,
      auto_send_email: Boolean(data.auto_send_email),
    }
    settingsForm.value = { ...next }
    savedSettings.value = { ...next }
    settingsRevision.value = Number(data.revision || 0)
    mailConfigured.value = Boolean(data.mail_configured)
  } catch (error) {
    pushAlert('error', tr('读取不要扫描功能配置失败'), error?.response?.data?.message || '')
  } finally {
    settingsLoading.value = false
  }
}

async function saveSettings() {
  if (settingsSaving.value || !settingsDirty.value) return
  settingsSaving.value = true
  try {
    const response = await http.put('/api/admin/do-not-scan/settings', {
      enabled: settingsForm.value.enabled,
      auto_send_email: settingsForm.value.auto_send_email,
      expected_revision: settingsRevision.value,
    })
    const data = response.data?.data || {}
    const next = {
      enabled: data.enabled !== false,
      auto_send_email: Boolean(data.auto_send_email),
    }
    settingsForm.value = { ...next }
    savedSettings.value = { ...next }
    settingsRevision.value = Number(data.revision || 0)
    mailConfigured.value = Boolean(data.mail_configured)
    pushAlert('success', tr('不要扫描功能配置已保存'))
  } catch (error) {
    pushAlert('error', tr('保存不要扫描功能配置失败'), error?.response?.data?.message || '')
  } finally {
    settingsSaving.value = false
  }
}

let requestSequence = 0
let requestsController = null

async function loadRequests() {
  requestsController?.abort()
  const controller = new AbortController()
  requestsController = controller
  const sequence = ++requestSequence
  loading.value = true
  try {
    const response = await http.get('/api/admin/do-not-scan/requests', {
      params: {
        status: activeStatus.value,
        q: searchQuery.value.trim() || undefined,
        page: page.value,
        page_size: PAGE_SIZE,
      },
      signal: controller.signal,
    })
    if (sequence !== requestSequence) return
    const data = response.data?.data || {}
    items.value = Array.isArray(data.items) ? data.items : []
    total.value = Number(data.total || 0)
    counts.value = {
      pending: Number(data.counts?.pending || 0),
      approved: Number(data.counts?.approved || 0),
      rejected: Number(data.counts?.rejected || 0),
      all: Number(data.counts?.all || 0),
    }
  } catch (error) {
    if (sequence !== requestSequence || error?.code === 'ERR_CANCELED') return
    pushAlert('error', tr('读取排除扫描申请失败'), error?.response?.data?.message || '')
  } finally {
    if (sequence === requestSequence) {
      loading.value = false
      requestsController = null
    }
  }
}

function switchStatus(status) {
  if (activeStatus.value === status) return
  activeStatus.value = status
  page.value = 1
  loadRequests()
}

function runSearch() {
  page.value = 1
  loadRequests()
}

function changePage(nextPage) {
  page.value = nextPage
  loadRequests()
}

function openDetail(record) {
  detailRecord.value = record
}

function closeDetail() {
  detailRecord.value = null
}

function openReviewDialog(record, action) {
  reviewDialog.value = {
    open: true,
    action,
    record,
    note: '',
  }
}

function closeReviewDialog() {
  if (actionLoading.value) return
  reviewDialog.value.open = false
  reviewDialog.value.record = null
  reviewDialog.value.note = ''
}

async function submitReviewDecision() {
  const { record, action, note } = reviewDialog.value
  if (!record || actionLoading.value) return

  actionLoading.value = true
  try {
    const endpoint = `/api/admin/do-not-scan/requests/${record.id}/${action}`
    const response = await http.post(endpoint, { review_note: note.trim() })
    const updated = response.data?.data
    reviewDialog.value.open = false
    reviewDialog.value.record = null
    reviewDialog.value.note = ''
    if (detailRecord.value?.id === record.id && updated) {
      detailRecord.value = updated
    }
    pushAlert(
      'success',
      action === 'approve' ? tr('已审核通过并纳入排除名单') : tr('已拒绝该排除扫描申请'),
      record.title,
    )
    await loadRequests()
    if (items.value.length === 0 && page.value > 1 && total.value > 0) {
      const maxPage = Math.max(1, Math.ceil(total.value / PAGE_SIZE))
      page.value = Math.min(page.value, maxPage)
      await loadRequests()
    }
  } catch (error) {
    pushAlert(
      'error',
      action === 'approve' ? tr('审核通过失败') : tr('拒绝申请失败'),
      error?.response?.data?.message || '',
    )
  } finally {
    actionLoading.value = false
  }
}

onMounted(() => {
  loadSettings()
  loadRequests()
})
</script>

<template>
  <main class="page-shell space-y-5">
    <div v-if="alerts.length" class="space-y-2">
      <AppAlert
        v-for="alert in alerts"
        :key="alert.id"
        :type="alert.type"
        :title="alert.title"
        :description="alert.description"
        :timeout="alert.timeout"
        @close="closeAlert(alert.id)"
      />
    </div>

    <div class="flex flex-wrap items-start justify-between gap-4">
      <div>
        <h1 class="page-title flex items-center gap-2">
          <!-- <ShieldBan class="size-6 shrink-0" aria-hidden="true" /> -->
          <span>{{ tr("排除扫描审核") }}</span>
        </h1>
        <p class="mt-1 text-sm opacity-70">
          {{ tr("审核公开页面提交的不要扫描申请；仅在管理员审核通过后，对应 IP/CIDR 与域名才会写入系统排除名单。") }}
        </p>
      </div>

      <div class="flex flex-wrap items-center gap-2">
        <a href="/do-not-scan" target="_blank" rel="noopener noreferrer" class="btn btn-outline btn-sm gap-1.5">
          <ExternalLink class="size-4" aria-hidden="true" />
          {{ tr("打开申请页面") }}
        </a>
        <a href="/do-not-scan-query" target="_blank" rel="noopener noreferrer" class="btn btn-outline btn-sm gap-1.5">
          <ExternalLink class="size-4" aria-hidden="true" />
          {{ tr("打开查询页面") }}
        </a>
        <router-link to="/setting/runtime" class="btn btn-ghost btn-sm">
          {{ tr("查看运行排除策略") }}
        </router-link>
        <button type="button" class="btn btn-neutral btn-sm gap-1.5" :disabled="loading" @click="loadRequests">
          <RefreshCw class="size-4" :class="{ 'animate-spin': loading }" aria-hidden="true" />
          {{ tr("刷新") }}
        </button>
      </div>
    </div>

    <div class="card card-border border-base-300 bg-base-100">
      <div class="card-body gap-4 p-4 sm:p-5">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div class="flex items-center gap-2">
            <SlidersHorizontal class="size-4 opacity-70" aria-hidden="true" />
            <h2 class="text-base font-semibold">{{ tr("功能控制与邮件通知") }}</h2>
          </div>
          <button
            type="button"
            class="btn btn-neutral btn-sm gap-1.5"
            :disabled="settingsLoading || settingsSaving || !settingsDirty"
            @click="saveSettings"
          >
            <Save class="size-4" aria-hidden="true" />
            {{ settingsSaving ? tr("保存中...") : tr("保存配置") }}
          </button>
        </div>

        <div class="grid grid-cols-1 gap-4 md:grid-cols-2">
          <label class="flex cursor-pointer items-start justify-between gap-4 rounded-box border border-base-300 bg-base-200/40 p-3.5">
            <div class="min-w-0">
              <div class="text-sm font-medium">{{ tr("开启不要扫描功能") }}</div>
              <p class="mt-1 text-xs opacity-70">
                {{ tr("关闭后将停用公开的不要扫描申请与进度查询入口，管理后台仍可查看历史记录。") }}
              </p>
            </div>
            <input
              v-model="settingsForm.enabled"
              type="checkbox"
              class="toggle toggle-neutral mt-0.5 shrink-0"
              :disabled="settingsLoading || settingsSaving"
            >
          </label>

          <label class="flex cursor-pointer items-start justify-between gap-4 rounded-box border border-base-300 bg-base-200/40 p-3.5">
            <div class="min-w-0">
              <div class="flex flex-wrap items-center gap-2 text-sm font-medium">
                <Mail class="size-4 opacity-70" aria-hidden="true" />
                <span>{{ tr("自动发送邮件至提交邮箱") }}</span>
                <span v-if="!settingsLoading && !mailConfigured" class="badge badge-warning badge-xs">
                  {{ tr("未配置发信邮箱") }}
                </span>
              </div>
              <p class="mt-1 text-xs opacity-70">
                {{ tr("开启后，在用户提交申请以及管理员审核通过/拒绝时，系统将自动发送通知邮件到提交的联系邮箱。") }}
              </p>
            </div>
            <input
              v-model="settingsForm.auto_send_email"
              type="checkbox"
              class="toggle toggle-neutral mt-0.5 shrink-0"
              :disabled="settingsLoading || settingsSaving"
            >
          </label>
        </div>

        <div v-if="settingsForm.auto_send_email && !settingsLoading && !mailConfigured" role="alert" class="alert alert-warning text-xs">
          <span>{{ tr("当前尚未配置可用的邮件通知渠道或 SMTP 发件服务器，自动发信将在完成邮件配置后生效。") }}</span>
          <router-link to="/setting/notifications" class="btn btn-ghost btn-xs shrink-0">{{ tr("前往通知渠道配置") }}</router-link>
        </div>
      </div>
    </div>

    <div class="card card-border border-base-300 bg-base-100">
      <div class="card-body gap-4 p-4 sm:p-6">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div role="tablist" class="tabs tabs-box">
            <button
              v-for="tab in statusTabs"
              :key="tab.key"
              type="button"
              role="tab"
              class="tab gap-1.5"
              :class="{ 'tab-active': activeStatus === tab.key }"
              @click="switchStatus(tab.key)"
            >
              <span>{{ tab.label }}</span>
              <span class="badge badge-sm tabular-nums" :class="tab.key === 'pending' && tab.count > 0 ? 'badge-warning' : 'badge-ghost'">
                {{ tab.count }}
              </span>
            </button>
          </div>

          <form class="join w-full sm:w-auto" @submit.prevent="runSearch">
            <label class="input input-bordered input-sm join-item flex w-full items-center gap-2 sm:w-72">
              <Search class="size-4 opacity-60" aria-hidden="true" />
              <input
                v-model="searchQuery"
                type="search"
                class="grow"
                :placeholder="tr('搜索标题、邮箱、IP/CIDR 或域名')"
              >
            </label>
            <button type="submit" class="btn btn-neutral btn-sm join-item" :disabled="loading">
              {{ tr("搜索") }}
            </button>
          </form>
        </div>

        <div class="overflow-x-auto">
          <table class="table table-zebra">
            <thead>
              <tr>
                <th>{{ tr("申请标题") }}</th>
                <th>{{ tr("申请人与类型") }}</th>
                <th>{{ tr("IP / CIDR 目标") }}</th>
                <th>{{ tr("域名目标") }}</th>
                <th>{{ tr("状态") }}</th>
                <th>{{ tr("提交时间") }}</th>
                <th class="text-right">{{ tr("操作") }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-if="loading && items.length === 0">
                <td colspan="7" class="py-10 text-center opacity-70">
                  <span class="loading loading-spinner loading-md" />
                </td>
              </tr>
              <tr v-else-if="items.length === 0">
                <td colspan="7" class="py-10 text-center text-sm opacity-65">
                  {{ tr("当前筛选条件下暂无排除扫描申请。") }}
                </td>
              </tr>
              <tr v-for="item in items" :key="item.id">
                <td class="max-w-xs">
                  <div class="font-medium break-words">{{ item.title }}</div>
                  <div class="mt-0.5 font-mono text-xs opacity-55">{{ item.id }}</div>
                </td>
                <td>
                  <div class="text-sm break-all">{{ item.contact_email }}</div>
                  <div class="mt-1">
                    <span class="badge badge-outline badge-sm">{{ userTypeLabel(item.user_type) }}</span>
                  </div>
                </td>
                <td class="max-w-xs">
                  <div v-if="item.ip_targets?.length" class="flex flex-wrap gap-1">
                    <span v-for="target in item.ip_targets.slice(0, 3)" :key="target" class="badge badge-ghost badge-sm font-mono">{{ target }}</span>
                    <span v-if="item.ip_targets.length > 3" class="badge badge-ghost badge-sm">+{{ item.ip_targets.length - 3 }}</span>
                  </div>
                  <span v-else class="text-xs opacity-50">—</span>
                </td>
                <td class="max-w-xs">
                  <div v-if="item.domain_targets?.length" class="flex flex-wrap gap-1">
                    <span v-for="target in item.domain_targets.slice(0, 3)" :key="target" class="badge badge-ghost badge-sm font-mono">{{ target }}</span>
                    <span v-if="item.domain_targets.length > 3" class="badge badge-ghost badge-sm">+{{ item.domain_targets.length - 3 }}</span>
                  </div>
                  <span v-else class="text-xs opacity-50">—</span>
                </td>
                <td>
                  <span class="badge badge-sm" :class="statusBadgeClass(item.status)">
                    {{ requestStatusLabel(item.status) }}
                  </span>
                  <div v-if="item.reviewed_by_username" class="mt-1 text-xs opacity-65">
                    {{ item.reviewed_by_username }}
                  </div>
                </td>
                <td class="whitespace-nowrap text-xs opacity-80">
                  {{ formatSystemDateTime(item.created_at) }}
                </td>
                <td class="text-right">
                  <div class="inline-flex flex-wrap justify-end gap-1.5">
                    <button type="button" class="btn btn-ghost btn-xs gap-1" @click="openDetail(item)">
                      <Eye class="size-3.5" aria-hidden="true" />
                      {{ tr("详情") }}
                    </button>
                    <template v-if="item.status === 'pending'">
                      <button
                        type="button"
                        class="btn btn-success btn-xs gap-1"
                        :disabled="actionLoading"
                        @click="openReviewDialog(item, 'approve')"
                      >
                        <Check class="size-3.5" aria-hidden="true" />
                        {{ tr("通过") }}
                      </button>
                      <button
                        type="button"
                        class="btn btn-error btn-outline btn-xs gap-1"
                        :disabled="actionLoading"
                        @click="openReviewDialog(item, 'reject')"
                      >
                        <X class="size-3.5" aria-hidden="true" />
                        {{ tr("拒绝") }}
                      </button>
                    </template>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <div class="flex flex-wrap items-center justify-between gap-3 border-t border-base-300 pt-3 text-sm">
          <span class="opacity-70">{{ tr("共 {0} 条记录", [total]) }}</span>
          <TablePagination :page="page" :total-pages="totalPages" :disabled="loading" @change="changePage" />
        </div>
      </div>
    </div>

    <dialog v-if="detailRecord" class="modal modal-open">
      <div class="modal-box max-w-2xl space-y-4">
        <div class="flex items-start justify-between gap-3">
          <div>
            <h2 class="text-lg font-bold">{{ detailRecord.title }}</h2>
            <p class="mt-0.5 font-mono text-xs opacity-60">{{ detailRecord.id }}</p>
          </div>
          <span class="badge" :class="statusBadgeClass(detailRecord.status)">
            {{ requestStatusLabel(detailRecord.status) }}
          </span>
        </div>

        <div class="grid grid-cols-1 gap-3 rounded-box border border-base-300 bg-base-200/50 p-3.5 text-sm sm:grid-cols-2">
          <div>
            <div class="text-xs opacity-65">{{ tr("联系邮箱") }}</div>
            <div class="mt-0.5 font-medium break-all">{{ detailRecord.contact_email }}</div>
          </div>
          <div>
            <div class="text-xs opacity-65">{{ tr("用户类型") }}</div>
            <div class="mt-0.5 font-medium">{{ userTypeLabel(detailRecord.user_type) }}</div>
          </div>
          <div>
            <div class="text-xs opacity-65">{{ tr("提交时间") }}</div>
            <div class="mt-0.5">{{ formatSystemDateTime(detailRecord.created_at) }}</div>
          </div>
          <div>
            <div class="text-xs opacity-65">{{ tr("来源 IP") }}</div>
            <div class="mt-0.5 font-mono">{{ detailRecord.source_ip || '—' }}</div>
          </div>
          <div>
            <div class="text-xs opacity-65">{{ tr("设备类型") }}</div>
            <div class="mt-0.5 font-medium">
              {{ deviceTypeLabel(detailRecord.client_device?.deviceType) || tr("未知") }}
              <span v-if="detailRecord.client_device?.deviceModel" class="ml-1 text-xs opacity-70">
                ({{ detailRecord.client_device.deviceModel }})
              </span>
            </div>
          </div>
          <div>
            <div class="text-xs opacity-65">{{ tr("提交设备") }}</div>
            <div class="mt-1">
              <DeviceInfoBadge :device="detailRecord.client_device" :user-agent="detailRecord.user_agent || ''" />
            </div>
          </div>
          <div v-if="detailRecord.reviewed_at">
            <div class="text-xs opacity-65">{{ tr("审核人") }}</div>
            <div class="mt-0.5">{{ detailRecord.reviewed_by_username || '—' }}</div>
          </div>
          <div v-if="detailRecord.reviewed_at">
            <div class="text-xs opacity-65">{{ tr("审核时间") }}</div>
            <div class="mt-0.5">{{ formatSystemDateTime(detailRecord.reviewed_at) }}</div>
          </div>
        </div>

        <div v-if="detailRecord.review_note" class="rounded-box border border-base-300 bg-base-200/40 p-3 text-sm">
          <div class="text-xs font-semibold opacity-70">{{ tr("审核备注") }}</div>
          <p class="mt-1 whitespace-pre-wrap break-words">{{ detailRecord.review_note }}</p>
        </div>

        <div class="space-y-3">
          <div>
            <div class="mb-1.5 text-xs font-semibold opacity-70">
              {{ tr("IP / CIDR 目标") }} ({{ detailRecord.ip_targets?.length || 0 }})
            </div>
            <div v-if="detailRecord.ip_targets?.length" class="flex max-h-40 flex-wrap gap-1.5 overflow-y-auto rounded-box border border-base-300 p-2.5">
              <span v-for="target in detailRecord.ip_targets" :key="target" class="badge badge-outline font-mono text-xs">{{ target }}</span>
            </div>
            <p v-else class="text-xs opacity-55">{{ tr("无") }}</p>
          </div>

          <div>
            <div class="mb-1.5 text-xs font-semibold opacity-70">
              {{ tr("域名目标") }} ({{ detailRecord.domain_targets?.length || 0 }})
            </div>
            <div v-if="detailRecord.domain_targets?.length" class="flex max-h-40 flex-wrap gap-1.5 overflow-y-auto rounded-box border border-base-300 p-2.5">
              <span v-for="target in detailRecord.domain_targets" :key="target" class="badge badge-outline font-mono text-xs">{{ target }}</span>
            </div>
            <p v-else class="text-xs opacity-55">{{ tr("无") }}</p>
          </div>

          <div>
            <div class="mb-1.5 text-xs font-semibold opacity-70">
              {{ tr("提交请求头") }}
            </div>
            <div v-if="headerEntries(detailRecord.request_headers).length" class="max-h-48 overflow-y-auto rounded-box border border-base-300 bg-base-200/40 p-2.5">
              <dl class="space-y-1.5 font-mono text-xs">
                <div
                  v-for="[name, value] in headerEntries(detailRecord.request_headers)"
                  :key="name"
                  class="grid grid-cols-1 gap-0.5 sm:grid-cols-[11rem_1fr] sm:gap-2"
                >
                  <dt class="font-semibold text-base-content/70 break-all">{{ name }}</dt>
                  <dd class="break-all text-base-content">{{ value }}</dd>
                </div>
              </dl>
            </div>
            <div v-else-if="detailRecord.user_agent" class="rounded-box border border-base-300 bg-base-200/40 p-2.5 font-mono text-xs break-all">
              <span class="font-semibold text-base-content/70">user-agent: </span>
              <span>{{ detailRecord.user_agent }}</span>
            </div>
            <p v-else class="text-xs opacity-55">{{ tr("无") }}</p>
          </div>
        </div>

        <div class="modal-action flex-wrap justify-between gap-2">
          <div v-if="detailRecord.status === 'pending'" class="flex gap-2">
            <button
              type="button"
              class="btn btn-success btn-sm"
              :disabled="actionLoading"
              @click="openReviewDialog(detailRecord, 'approve')"
            >
              {{ tr("通过并加入排除名单") }}
            </button>
            <button
              type="button"
              class="btn btn-error btn-outline btn-sm"
              :disabled="actionLoading"
              @click="openReviewDialog(detailRecord, 'reject')"
            >
              {{ tr("拒绝") }}
            </button>
          </div>
          <button type="button" class="btn btn-ghost btn-sm ml-auto" @click="closeDetail">
            {{ tr("关闭") }}
          </button>
        </div>
      </div>
      <form method="dialog" class="modal-backdrop" @submit.prevent="closeDetail">
        <button type="submit">close</button>
      </form>
    </dialog>

    <dialog v-if="reviewDialog.open && reviewDialog.record" class="modal modal-open">
      <div class="modal-box max-w-lg space-y-4">
        <h2 class="text-lg font-bold">
          {{ reviewDialog.action === 'approve' ? tr("确认通过并加入排除名单") : tr("确认拒绝排除扫描申请") }}
        </h2>
        <p class="text-sm opacity-80">
          {{ reviewDialog.action === 'approve'
            ? tr("审核通过后，申请中的 IP/CIDR 与域名目标将自动合并写入系统排除名单并立即生效。")
            : tr("拒绝后，该申请中的目标不会被纳入排除名单。") }}
        </p>

        <div class="rounded-box border border-base-300 bg-base-200/50 p-3 text-sm">
          <div class="font-medium">{{ reviewDialog.record.title }}</div>
          <div class="mt-1 text-xs opacity-70">
            {{ tr("IP / CIDR：{0} 条 · 域名：{1} 条", [reviewDialog.record.ip_targets?.length || 0, reviewDialog.record.domain_targets?.length || 0]) }}
          </div>
        </div>

        <fieldset class="fieldset">
          <legend class="fieldset-legend text-sm font-semibold">{{ tr("审核备注（可选）") }}</legend>
          <textarea
            v-model="reviewDialog.note"
            rows="3"
            maxlength="500"
            class="textarea textarea-bordered w-full"
            :placeholder="reviewDialog.action === 'approve' ? tr('例如：已核实归属邮箱，同意纳入排除名单') : tr('例如：无法核实归属关系或目标范围过大')"
          />
        </fieldset>

        <div class="modal-action">
          <button type="button" class="btn btn-ghost btn-sm" :disabled="actionLoading" @click="closeReviewDialog">
            {{ tr("取消") }}
          </button>
          <button
            type="button"
            class="btn btn-sm"
            :class="reviewDialog.action === 'approve' ? 'btn-success' : 'btn-error'"
            :disabled="actionLoading"
            @click="submitReviewDecision"
          >
            {{ actionLoading ? tr("提交中...") : (reviewDialog.action === 'approve' ? tr("确认通过") : tr("确认拒绝")) }}
          </button>
        </div>
      </div>
      <form method="dialog" class="modal-backdrop" @submit.prevent="closeReviewDialog">
        <button type="submit">close</button>
      </form>
    </dialog>
  </main>
</template>
