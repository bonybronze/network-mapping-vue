<script setup>
import { tr } from '@/i18n/index.js'
import { formatDateTime as formatSystemDateTime } from '@/i18n/time.js'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { Check, Copy, RotateCw } from '@lucide/vue'
import AppAlert from '@/components/AppAlert.vue'
import CellText from '@/components/CellText.vue'
import DeviceInfoBadge from '@/components/DeviceInfoBadge.vue'
import EmptyState from '@/components/EmptyState.vue'
import UserPermissionsSummary from '@/components/UserPermissionsSummary.vue'
import UserSearchHistoryCard from '@/components/UserSearchHistoryCard.vue'
import http from '@/utils/http'

const route = useRoute()
const userId = computed(() => String(route.params.userId || '').trim())
const searchHistoryEndpoint = computed(() => (userId.value ? `/api/admin/users/${userId.value}/search-history` : ''))

const alerts = ref([])
const userDetail = ref(null)
const loadingUserInfo = ref(false)
const userLoadError = ref('')
const loginRecords = ref([])
const loginRecordsLoading = ref(false)
const loginRecordsFailed = ref(false)
const loginOutcome = ref('')
const loginPagination = ref({ page: 1, pageSize: 10, total: 0, totalPages: 1 })
const searchHistoryCard = ref(null)
const copiedKey = ref('')
let copyTimer = null

const roles = {
  1: '管理员',
  2: '普通用户',
  3: '只读用户',
  4: '审计用户',
}

function pushAlert(type, title, description = '', timeout = 7000) {
  alerts.value.unshift({
    id: crypto.randomUUID(),
    type,
    title,
    description,
    timeout,
  })
}

function closeAlert(id) {
  alerts.value = alerts.value.filter((alert) => alert.id !== id)
}

function apiMessage(error, fallback) {
  if (error?.response?.status === 403) return tr('仅管理员可以执行此操作。')
  return error?.response?.data?.message || fallback
}

function formatTime(value) {
  if (value === null || value === undefined || value === '') return '--'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '--'
  return formatSystemDateTime(date)
}

function roleLabel(role) {
  return tr(roles[role] || '未知')
}

function statusInfo(status) {
  const values = {
    active: { get label() { return tr('正常') }, class: 'badge-success' },
    disabled: { get label() { return tr('已禁用') }, class: 'badge-error' },
    locked: { get label() { return tr('登录锁定') }, class: 'badge-warning' },
    deleted: { get label() { return tr('已删除') }, class: 'badge-ghost' },
  }
  return values[status] || { label: status || tr('未知'), class: 'badge-ghost' }
}

function loginMethodLabel(value) {
  if (value === 'oidc' || value === 'oidc_totp') return tr('企业单点登录')
  return value === 'password_totp' ? tr('密码 + 2FA') : tr('密码')
}

function loginResultLabel(value) {
  return value === 'success' ? tr('成功') : tr('失败')
}

function loginResultClass(value) {
  return value === 'success' ? 'badge-success' : 'badge-error'
}

function loginReasonLabel(value) {
  return {
    get invalid_credentials() { return tr('用户名或密码错误') },
    get invalid_totp() { return tr('2FA 验证码错误') },
    get ip_not_allowlisted() { return tr('登录 IP 不在白名单中') },
    get legacy_login_failure() { return tr('旧版登录失败') },
  }[value] || '--'
}

async function copyValue(value, key) {
  if (!value || value === '--') return
  let copied = false
  try {
    await navigator.clipboard.writeText(value)
    copied = true
  } catch {
    const textarea = window.document.createElement('textarea')
    textarea.value = value
    textarea.setAttribute('readonly', '')
    textarea.style.position = 'fixed'
    textarea.style.opacity = '0'
    window.document.body.appendChild(textarea)
    textarea.select()
    try {
      copied = window.document.execCommand('copy')
    } catch {
      copied = false
    } finally {
      textarea.remove()
    }
  }
  if (!copied) {
    pushAlert('error', tr('浏览器不允许复制，请手动选择文本。'))
    return
  }
  copiedKey.value = key
  if (copyTimer) clearTimeout(copyTimer)
  copyTimer = setTimeout(() => {
    if (copiedKey.value === key) copiedKey.value = ''
  }, 1600)
}

async function fetchUserDetail() {
  if (!userId.value) return
  loadingUserInfo.value = true
  userLoadError.value = ''
  try {
    const response = await http.get(`/api/admin/users/${userId.value}`)
    if (response.data?.success !== true || !response.data?.data) {
      throw new Error(tr('无法从服务器读取用户信息，请稍后重试。'))
    }
    userDetail.value = response.data.data
  } catch (error) {
    console.error('fetch admin user detail failed', error)
    userDetail.value = null
    userLoadError.value = apiMessage(error, tr('无法从服务器读取用户信息，请稍后重试。'))
  } finally {
    loadingUserInfo.value = false
  }
}

async function fetchLoginRecords(page = 1) {
  if (!userId.value || loginRecordsLoading.value) return
  loginRecordsLoading.value = true
  try {
    const params = { page, pageSize: loginPagination.value.pageSize }
    if (loginOutcome.value) params.outcome = loginOutcome.value
    const response = await http.get(`/api/admin/users/${userId.value}/login-records`, { params })
    loginRecords.value = response.data?.data || []
    loginPagination.value = response.data?.pagination || loginPagination.value
    loginRecordsFailed.value = false
  } catch (error) {
    console.error('fetch admin user login records failed', error)
    loginRecordsFailed.value = true
    pushAlert('error', tr('登录记录加载失败'), apiMessage(error, tr('请稍后重试。')), 7000)
  } finally {
    loginRecordsLoading.value = false
  }
}

function reloadAll() {
  fetchUserDetail()
  fetchLoginRecords(loginPagination.value.page)
  searchHistoryCard.value?.reload()
}

watch(userId, () => {
  loginOutcome.value = ''
  loginPagination.value = { page: 1, pageSize: 10, total: 0, totalPages: 1 }
  fetchUserDetail()
  fetchLoginRecords(1)
})

onMounted(() => {
  fetchUserDetail()
  fetchLoginRecords(1)
})

onBeforeUnmount(() => {
  if (copyTimer) clearTimeout(copyTimer)
})
</script>

<template>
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

  <div class="page-shell space-y-5">
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h1 class="page-title">
          {{ userDetail ? `${tr('用户信息')} · ${userDetail.username}` : tr('用户信息') }}
        </h1>
        <p class="mt-1 text-sm opacity-65">{{ tr('查看该用户的账号资料、登录记录与搜索历史。') }}</p>
      </div>
      <div class="flex items-center gap-2">
        <RouterLink to="/admin/users" class="btn btn-ghost btn-sm">{{ tr('返回用户管理') }}</RouterLink>
        <button type="button" class="btn btn-ghost btn-sm" :disabled="loadingUserInfo" @click="reloadAll">
          <RotateCw :size="15" aria-hidden="true" />
          {{ tr('重新加载') }}
        </button>
      </div>
    </div>

    <div v-if="!loadingUserInfo && userLoadError" class="card border border-base-300 bg-base-100 p-5">
      <EmptyState type="error" :title="tr('用户信息加载失败')" :message="userLoadError" />
    </div>

    <template v-else>
      <div class="card gap-4 border border-base-300 bg-base-100 p-5">
        <div class="flex flex-wrap items-center justify-between gap-3 border-b border-base-300 pb-4">
          <div class="flex flex-wrap items-center gap-2">
            <h2 class="text-lg font-semibold">{{ tr('账号资料') }}</h2>
            <span v-if="userDetail" class="badge badge-ghost badge-sm font-medium">{{ roleLabel(userDetail.role) }}</span>
            <span v-if="userDetail" class="badge badge-sm" :class="statusInfo(userDetail.status).class">{{ statusInfo(userDetail.status).label }}</span>
            <span v-if="userDetail?.isSelf" class="badge badge-outline badge-xs">{{ tr('当前账号') }}</span>
          </div>
        </div>

        <div v-if="loadingUserInfo" class="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div class="skeleton h-14 w-full rounded-field"></div>
          <div class="skeleton h-14 w-full rounded-field"></div>
          <div class="skeleton h-14 w-full rounded-field"></div>
          <div class="skeleton h-14 w-full rounded-field"></div>
          <div class="skeleton h-14 w-full rounded-field"></div>
          <div class="skeleton h-14 w-full rounded-field"></div>
          <div class="skeleton h-14 w-full rounded-field"></div>
          <div class="skeleton h-14 w-full rounded-field"></div>
        </div>

        <div v-else-if="userDetail" class="grid min-w-0 gap-4 sm:grid-cols-2">
          <fieldset class="fieldset min-w-0">
            <legend class="fieldset-legend">{{ tr('用户名') }}</legend>
            <div class="flex min-h-10 w-full items-center gap-2 rounded-field bg-base-200 px-3 text-sm" :class="userDetail.username ? 'py-1.5 pr-1.5' : 'py-2'">
              <span class="min-w-0 flex-1 break-all" :class="userDetail.username ? 'select-all' : ''">{{ userDetail.username || '—' }}</span>
              <button v-if="userDetail.username" type="button" class="btn btn-ghost btn-xs btn-square shrink-0" :aria-label="tr(copiedKey === 'username' ? '已复制' : '复制')" :title="tr(copiedKey === 'username' ? '已复制' : '复制')" @click="copyValue(userDetail.username, 'username')">
                <Check v-if="copiedKey === 'username'" :size="14" class="text-success" aria-hidden="true" />
                <Copy v-else :size="14" aria-hidden="true" />
              </button>
            </div>
          </fieldset>

          <fieldset class="fieldset min-w-0">
            <legend class="fieldset-legend">{{ tr('邮箱') }}</legend>
            <div class="flex min-h-10 w-full items-center gap-2 rounded-field bg-base-200 px-3 text-sm" :class="userDetail.email ? 'py-1.5 pr-1.5' : 'py-2'">
              <span class="min-w-0 flex-1 break-all font-mono" :class="userDetail.email ? 'select-all' : ''">{{ userDetail.email || '—' }}</span>
              <button v-if="userDetail.email" type="button" class="btn btn-ghost btn-xs btn-square shrink-0" :aria-label="tr(copiedKey === 'email' ? '已复制' : '复制')" :title="tr(copiedKey === 'email' ? '已复制' : '复制')" @click="copyValue(userDetail.email, 'email')">
                <Check v-if="copiedKey === 'email'" :size="14" class="text-success" aria-hidden="true" />
                <Copy v-else :size="14" aria-hidden="true" />
              </button>
            </div>
          </fieldset>

          <fieldset class="fieldset min-w-0">
            <legend class="fieldset-legend">{{ tr('用户类型') }}</legend>
            <div class="flex min-h-10 w-full items-center rounded-field bg-base-200 px-3 py-2 text-sm">{{ roleLabel(userDetail.role) }}</div>
          </fieldset>

          <fieldset class="fieldset min-w-0">
            <legend class="fieldset-legend">{{ tr('是否限制登录') }}</legend>
            <div class="flex min-h-10 w-full items-center rounded-field bg-base-200 px-3 py-2 text-sm">{{ userDetail.limitLogin ? tr('是') : tr('否') }}</div>
          </fieldset>

          <fieldset class="fieldset min-w-0">
            <legend class="fieldset-legend">{{ tr('2FA 状态') }}</legend>
            <div class="flex min-h-10 w-full items-center rounded-field bg-base-200 px-3 py-2 text-sm">{{ userDetail.enable2fa ? tr('已启用') : tr('未启用') }}</div>
          </fieldset>

          <fieldset class="fieldset min-w-0">
            <legend class="fieldset-legend">{{ tr('有效会话') }}</legend>
            <div class="flex min-h-10 w-full items-center rounded-field bg-base-200 px-3 py-2 text-sm tabular-nums">{{ userDetail.activeSessionCount }}</div>
          </fieldset>

          <fieldset class="fieldset min-w-0">
            <legend class="fieldset-legend">{{ tr('创建时间') }}</legend>
            <div class="flex min-h-10 w-full items-center rounded-field bg-base-200 px-3 py-2 text-sm tabular-nums">{{ formatTime(userDetail.createTime) }}</div>
          </fieldset>

          <fieldset class="fieldset min-w-0">
            <legend class="fieldset-legend">{{ tr('更新时间') }}</legend>
            <div class="flex min-h-10 w-full items-center rounded-field bg-base-200 px-3 py-2 text-sm tabular-nums">{{ formatTime(userDetail.updateAt) }}</div>
          </fieldset>

          <fieldset class="fieldset min-w-0">
            <legend class="fieldset-legend">{{ tr('最后一次登录时间') }}</legend>
            <div class="flex min-h-10 w-full items-center rounded-field bg-base-200 px-3 py-2 text-sm tabular-nums">{{ formatTime(userDetail.lastLoginAt) }}</div>
          </fieldset>

          <fieldset class="fieldset min-w-0">
            <legend class="fieldset-legend">{{ tr('最后一次登录 IP') }}</legend>
            <div class="flex min-h-10 w-full items-center rounded-field bg-base-200 px-3 py-2 font-mono text-sm break-all">{{ userDetail.lastLoginIp || '--' }}</div>
          </fieldset>

          <UserPermissionsSummary
            :role="userDetail.role"
            :policy="userDetail.accessPolicy"
            :legacy-user="Boolean(userDetail.legacyUser)"
          />
        </div>
      </div>

      <div class="card gap-4 border border-base-300 bg-base-100 p-5">
        <div class="flex flex-wrap items-start justify-between gap-4 border-b border-base-300 pb-4">
          <div>
            <h2 class="text-lg font-semibold">{{ tr('登录记录') }}</h2>
            <p class="mt-1 text-xs opacity-60">{{ tr('查看账号近期的成功登录和失败尝试。') }}</p>
          </div>
          <select v-model="loginOutcome" class="select select-bordered select-sm" :disabled="loginRecordsLoading" @change="fetchLoginRecords(1)">
            <option value="">{{ tr('全部结果') }}</option>
            <option value="success">{{ tr('成功') }}</option>
            <option value="failure">{{ tr('失败') }}</option>
          </select>
        </div>

        <div v-if="loginRecordsLoading" class="grid min-h-36 place-items-center">
          <span class="loading loading-spinner loading-md"></span>
        </div>
        <div v-else-if="loginRecordsFailed" class="grid min-h-36 place-items-center rounded-field bg-base-200 text-sm opacity-60">{{ tr('登录记录加载失败') }}</div>
        <div v-else-if="loginRecords.length === 0" class="grid min-h-36 place-items-center rounded-field bg-base-200 text-sm opacity-60">{{ tr('暂无登录记录') }}</div>
        <div v-else class="overflow-x-auto">
          <table class="table">
            <thead>
              <tr>
                <th>{{ tr('时间') }}</th>
                <th>{{ tr('结果') }}</th>
                <th>{{ tr('认证方式') }}</th>
                <th>{{ tr('来源 IP') }}</th>
                <th>{{ tr('说明') }}</th>
                <th>{{ tr('登录设备') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="record in loginRecords" :key="record.eventId">
                <td class="whitespace-nowrap">{{ formatTime(record.occurredAt) }}</td>
                <td><span class="badge badge-sm" :class="loginResultClass(record.outcome)">{{ loginResultLabel(record.outcome) }}</span></td>
                <td>{{ loginMethodLabel(record.authMethod) }}</td>
                <td class="max-w-40 font-mono text-xs"><CellText :text="record.sourceIp || '--'" /></td>
                <td>{{ loginReasonLabel(record.reasonCode) }}</td>
                <td class="max-w-72"><DeviceInfoBadge :device="record.device" :user-agent="record.userAgent" /></td>
              </tr>
            </tbody>
          </table>
        </div>
        <div v-if="loginRecords.length" class="flex items-center justify-between border-t border-base-300 pt-4 text-xs">
          <span class="opacity-60">{{ tr('共') }} {{ loginPagination.total }} {{ tr('条，第') }} {{ loginPagination.page }} / {{ loginPagination.totalPages }} {{ tr('页') }}</span>
          <div class="join">
            <button class="btn btn-sm join-item" :disabled="loginPagination.page <= 1 || loginRecordsLoading" @click="fetchLoginRecords(loginPagination.page - 1)">{{ tr('上一页') }}</button>
            <button class="btn btn-sm join-item" :disabled="loginPagination.page >= loginPagination.totalPages || loginRecordsLoading" @click="fetchLoginRecords(loginPagination.page + 1)">{{ tr('下一页') }}</button>
          </div>
        </div>
      </div>

      <UserSearchHistoryCard
        v-if="searchHistoryEndpoint"
        ref="searchHistoryCard"
        :endpoint="searchHistoryEndpoint"
        :show-admin-fields="true"
        @error="(title, description) => pushAlert('error', title, description, 7000)"
      />
    </template>
  </div>
</template>
