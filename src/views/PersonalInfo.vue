<script setup>
import { tr } from '../i18n/index.js'

import { formatDateTime as formatSystemDateTime } from '../i18n/time.js'
import { computed, onBeforeUnmount, onMounted, ref, useId } from 'vue'
import { Check, CircleX, Copy, RotateCw, SquarePen } from '@lucide/vue'
import AppAlert from '@/components/AppAlert.vue'
import AccessVerification from '@/components/AccessVerification.vue'
import { withAccountVerification } from '@/utils/accountVerification.js'
import CellText from '@/components/CellText.vue'
import ConfirmDialog from '@/components/ConfirmDialog.vue'
import DeviceInfoBadge from '@/components/DeviceInfoBadge.vue'
import UserPermissionsSummary from '@/components/UserPermissionsSummary.vue'
import UserSearchHistoryCard from '@/components/UserSearchHistoryCard.vue'
import { useUnsavedChanges } from '@/composables/useUnsavedChanges'
import http from '@/utils/http'

const formFieldId = useId()
const verification = ref(null)
const alerts = ref([])
const userInfo = ref({
  username: '',
  email: '',
  role: null,
  userType: '--',
  createdAt: '--',
  updatedAt: '--',
  lastLoginAt: '--',
  lastLoginIp: '--',
  loginRestricted: false
})
const currentAccess = ref(null)

const savedUserInfo = ref({ ...userInfo.value })
const editing = ref(false)
const loadingUserInfo = ref(false)
const savingUserInfo = ref(false)
const loginRecords = ref([])
const loginRecordsLoading = ref(false)
const loginRecordsFailed = ref(false)
const loginOutcome = ref('')
const loginPagination = ref({ page: 1, pageSize: 10, total: 0, totalPages: 1 })
const searchHistoryCard = ref(null)
const copiedKey = ref('')
let copyTimer = null

const showSave = computed(() => editing.value && (
  userInfo.value.username !== savedUserInfo.value.username
  || userInfo.value.email !== savedUserInfo.value.email
))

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

function formatTime(value) {
  if (value === null || value === undefined || value === '') return '--'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '--'
  return formatSystemDateTime(date)
}

function normalizeUserInfo(rawUserInfo) {
  return {
    username: rawUserInfo?.username || '',
    email: rawUserInfo?.email || '',
    role: rawUserInfo?.role ?? null,
    ssoOnly: Boolean(rawUserInfo?.sso_only),
    userType: ({ 1: tr("管理员"), 2: tr("普通用户"), 3: tr("只读用户"), 4: tr("审计用户") })[rawUserInfo?.role] || tr("未知"),
    createdAt: rawUserInfo?.create_time,
    updatedAt: '--',
    lastLoginAt: rawUserInfo?.last_login_at,
    lastLoginIp: rawUserInfo?.last_login_ip || '--',
    loginRestricted: Boolean(rawUserInfo?.limit_login)
  }
}

function toggleEdit() {
  if (loadingUserInfo.value || savingUserInfo.value) return
  if (editing.value) {
    userInfo.value = { ...savedUserInfo.value }
    editing.value = false
    return
  }
  editing.value = true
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

function loginMethodLabel(value) {
  if (value === 'oidc' || value === 'oidc_totp') return tr('企业单点登录')
  return value === 'password_totp' ? tr("密码 + 2FA") : tr("密码")
}

function loginResultLabel(value) {
  return value === 'success' ? tr("成功") : tr("失败")
}

function loginResultClass(value) {
  return value === 'success' ? 'badge-success' : 'badge-error'
}

function loginReasonLabel(value) {
  return {
    get invalid_credentials() { return tr("用户名或密码错误") },
    get invalid_totp() { return tr("2FA 验证码错误") },
    get ip_not_allowlisted() { return tr("登录 IP 不在白名单中") },
    get legacy_login_failure() { return tr("旧版登录失败") }
  }[value] || '--'
}

async function fetchLoginRecords(page = 1) {
  if (loginRecordsLoading.value) return
  loginRecordsLoading.value = true
  try {
    const params = { page, pageSize: loginPagination.value.pageSize }
    if (loginOutcome.value) params.outcome = loginOutcome.value
    const response = await http.get('/api/user/login-records', { params })
    loginRecords.value = response.data?.data || []
    loginPagination.value = response.data?.pagination || loginPagination.value
    loginRecordsFailed.value = false
  } catch (error) {
    console.error('fetch login records failed', error)
    loginRecordsFailed.value = true
    pushAlert('error', tr("登录记录加载失败"), tr("请稍后重试。"), 7000)
  } finally {
    loginRecordsLoading.value = false
  }
}

async function fetchUserInfo() {
  loadingUserInfo.value = true
  try {
    const [response, accessResponse] = await Promise.all([
      http.get('/api/userinfo/get'),
      http.get('/api/access').catch(() => null),
    ])
    const rawUserInfo = Array.isArray(response.data) ? response.data[0] : response.data
    const normalizedUserInfo = normalizeUserInfo(rawUserInfo)
    userInfo.value = normalizedUserInfo
    savedUserInfo.value = { ...normalizedUserInfo }
    currentAccess.value = accessResponse?.data?.data || null
    editing.value = false
  } catch (error) {
    console.error('fetch user info failed', error)
    pushAlert('error', tr("个人信息加载失败"), tr("请稍后刷新页面重试。"), 7000)
  } finally {
    loadingUserInfo.value = false
  }
}

async function reloadAll() {
  if (savingUserInfo.value) return
  if (showSave.value && !await confirmDialog.value.ask({
    message: tr('重新加载会放弃未保存的修改，是否继续？'),
    confirmText: tr('放弃修改'),
    danger: true,
  })) return
  fetchUserInfo()
  fetchLoginRecords(loginPagination.value.page)
  searchHistoryCard.value?.reload()
}

async function saveUserInfo() {
  if (!showSave.value) return true
  if (savingUserInfo.value) return false

  savingUserInfo.value = true
  try {
    const payload = { username: userInfo.value.username.trim(), email: userInfo.value.email.trim() }
    const save = () => http.post('/api/userinfo/update', payload, { validateStatus: () => true })
    const response = await withAccountVerification(save, purpose => verification.value.verify(purpose), 'profile_update')
    if (!response) return false

    if (response.status === 200) {
      userInfo.value = { ...userInfo.value, ...payload }
      savedUserInfo.value = { ...userInfo.value }
      editing.value = false
      localStorage.setItem('username', payload.username)
      pushAlert('success', tr("个人信息已保存"), tr("账号资料已更新。"), 5000)
      return true
    } else {
      pushAlert('error', tr("个人信息保存失败"), response.data?.message || response.data?.error?.message || tr("服务器未接受本次更新。"), 7000)
      return false
    }
  } catch (error) {
    console.error('update user info failed', error)
    pushAlert('error', tr("个人信息保存失败"), tr("请检查网络连接后重试。"), 7000)
    return false
  } finally {
    savingUserInfo.value = false
  }
}

const confirmDialog = ref(null)
useUnsavedChanges(showSave, saveUserInfo, confirmDialog)

onMounted(() => {
  fetchUserInfo()
  fetchLoginRecords()
})

onBeforeUnmount(() => {
  if (copyTimer) clearTimeout(copyTimer)
})
</script>

<template>
  <ConfirmDialog ref="confirmDialog" />
  <AccessVerification ref="verification" />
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
        <h1 class="page-title">{{ tr("个人信息") }}</h1>
        <p class="mt-1 text-sm opacity-65">{{ tr("查看当前用户资料、登录状态和基础账号信息。") }}</p>
      </div>
      <button type="button" class="btn btn-ghost btn-sm" :disabled="loadingUserInfo || savingUserInfo" @click="reloadAll">
        <RotateCw :size="15" aria-hidden="true" />
        {{ tr('重新加载') }}
      </button>
    </div>

    <form class="card gap-4 border border-base-300 bg-base-100 p-5" @submit.prevent="saveUserInfo">
      <div class="flex flex-wrap items-center justify-between gap-3 border-b border-base-300 pb-4">
        <div class="flex flex-wrap items-center gap-2">
          <h2 class="text-lg font-semibold">{{ tr("账号资料") }}</h2>
          <span class="badge badge-ghost badge-sm font-medium">{{ userInfo.userType }}</span>
        </div>
        <button type="button" class="btn btn-ghost btn-sm" :disabled="loadingUserInfo || savingUserInfo" @click="toggleEdit">
          <CircleX v-if="editing" :size="15" aria-hidden="true" />
          <SquarePen v-else :size="15" aria-hidden="true" />
          {{ tr(editing ? '取消编辑' : '编辑配置') }}
        </button>
      </div>

      <div v-if="loadingUserInfo" class="space-y-4">
        <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div class="skeleton h-14 w-full rounded-field"></div>
          <div class="skeleton h-14 w-full rounded-field"></div>
          <div class="skeleton h-14 w-full rounded-field"></div>
          <div class="skeleton h-14 w-full rounded-field"></div>
          <div class="skeleton h-14 w-full rounded-field"></div>
          <div class="skeleton h-14 w-full rounded-field"></div>
          <div class="skeleton h-14 w-full rounded-field"></div>
          <div class="skeleton h-14 w-full rounded-field"></div>
        </div>
      </div>

      <Transition v-else name="edit-fade" mode="out-in">
        <fieldset :key="editing ? 'edit' : 'view'" class="grid min-w-0 gap-4 sm:grid-cols-2" :disabled="savingUserInfo">
        <fieldset class="fieldset min-w-0">
          <legend class="fieldset-legend"><label :for="`${formFieldId}-1`">{{ tr("用户名") }}</label></legend>
          <input v-if="editing" :id="`${formFieldId}-1`" v-model="userInfo.username" type="text" class="input input-bordered w-full" />
          <div v-else :id="`${formFieldId}-1`" class="flex min-h-10 w-full items-center gap-2 rounded-field bg-base-200 px-3 text-sm" :class="userInfo.username ? 'py-1.5 pr-1.5' : 'py-2'">
            <span class="min-w-0 flex-1 break-all" :class="userInfo.username ? 'select-all' : ''">{{ userInfo.username || '—' }}</span>
            <button v-if="userInfo.username" type="button" class="btn btn-ghost btn-xs btn-square shrink-0" :aria-label="tr(copiedKey === 'username' ? '已复制' : '复制')" :title="tr(copiedKey === 'username' ? '已复制' : '复制')" @click="copyValue(userInfo.username, 'username')">
              <Check v-if="copiedKey === 'username'" :size="14" class="text-success" aria-hidden="true" />
              <Copy v-else :size="14" aria-hidden="true" />
            </button>
          </div>
        </fieldset>

        <fieldset class="fieldset min-w-0">
          <legend class="fieldset-legend"><label :for="`${formFieldId}-2`">{{ tr("邮箱") }}</label></legend>
          <input v-if="editing && !userInfo.ssoOnly" :id="`${formFieldId}-2`" v-model="userInfo.email" type="email" class="input input-bordered w-full" />
          <div v-else :id="`${formFieldId}-2`" class="flex min-h-10 w-full items-center gap-2 rounded-field bg-base-200 px-3 text-sm" :class="userInfo.email ? 'py-1.5 pr-1.5' : 'py-2'">
            <span class="min-w-0 flex-1 break-all font-mono" :class="userInfo.email ? 'select-all' : ''">{{ userInfo.email || '—' }}</span>
            <button v-if="userInfo.email" type="button" class="btn btn-ghost btn-xs btn-square shrink-0" :aria-label="tr(copiedKey === 'email' ? '已复制' : '复制')" :title="tr(copiedKey === 'email' ? '已复制' : '复制')" @click="copyValue(userInfo.email, 'email')">
              <Check v-if="copiedKey === 'email'" :size="14" class="text-success" aria-hidden="true" />
              <Copy v-else :size="14" aria-hidden="true" />
            </button>
          </div>
          <p v-if="userInfo.ssoOnly" class="label text-xs opacity-60">{{ tr('企业账户邮箱由身份提供方管理') }}</p>
        </fieldset>

        <fieldset class="fieldset min-w-0">
          <legend class="fieldset-legend">{{ tr("用户类型") }}</legend>
          <div class="flex min-h-10 w-full items-center rounded-field bg-base-200 px-3 py-2 text-sm">{{ userInfo.userType }}</div>
        </fieldset>

        <fieldset class="fieldset min-w-0">
          <legend class="fieldset-legend">{{ tr("是否限制登录") }}</legend>
          <div class="flex min-h-10 w-full items-center rounded-field bg-base-200 px-3 py-2 text-sm">{{ userInfo.loginRestricted ? tr("是") : tr("否") }}</div>
        </fieldset>

        <fieldset class="fieldset min-w-0">
          <legend class="fieldset-legend">{{ tr("创建时间") }}</legend>
          <div class="flex min-h-10 w-full items-center rounded-field bg-base-200 px-3 py-2 text-sm tabular-nums">{{ formatTime(userInfo.createdAt) }}</div>
        </fieldset>

        <fieldset class="fieldset min-w-0">
          <legend class="fieldset-legend">{{ tr("更新时间") }}</legend>
          <div class="flex min-h-10 w-full items-center rounded-field bg-base-200 px-3 py-2 text-sm tabular-nums">{{ userInfo.updatedAt }}</div>
        </fieldset>

        <fieldset class="fieldset min-w-0">
          <legend class="fieldset-legend">{{ tr("最后一次登录时间") }}</legend>
          <div class="flex min-h-10 w-full items-center rounded-field bg-base-200 px-3 py-2 text-sm tabular-nums">{{ formatTime(userInfo.lastLoginAt) }}</div>
        </fieldset>

        <fieldset class="fieldset min-w-0">
          <legend class="fieldset-legend">{{ tr("最后一次登录 IP") }}</legend>
          <div class="flex min-h-10 w-full items-center rounded-field bg-base-200 px-3 py-2 font-mono text-sm break-all">{{ userInfo.lastLoginIp }}</div>
        </fieldset>

        <UserPermissionsSummary
          :role="currentAccess?.role ?? userInfo.role"
          :access="currentAccess"
          :legacy-user="Boolean(currentAccess?.legacy_user)"
        />
      </fieldset>
      </Transition>

      <Transition name="edit-bar">
        <div v-if="editing" class="flex flex-wrap items-center justify-between gap-3 border-t border-base-300 pt-4">
          <p class="text-xs opacity-60">{{ showSave ? tr('有未保存的修改') : tr('所有修改已保存') }}</p>
          <button type="submit" class="btn btn-neutral btn-sm" :disabled="!showSave || savingUserInfo">
            <span v-if="savingUserInfo" class="loading loading-spinner loading-sm" />
            {{ savingUserInfo ? tr("保存中...") : tr("保存配置") }}
          </button>
        </div>
      </Transition>
    </form>

    <div class="card gap-4 border border-base-300 bg-base-100 p-5">
      <div class="flex flex-wrap items-start justify-between gap-4 border-b border-base-300 pb-4">
        <div>
          <h2 class="text-lg font-semibold">{{ tr("登录记录") }}</h2>
          <p class="mt-1 text-xs opacity-60">{{ tr("查看账号近期的成功登录和失败尝试。") }}</p>
        </div>
        <select v-model="loginOutcome" class="select select-bordered select-sm" :disabled="loginRecordsLoading" @change="fetchLoginRecords(1)">
          <option value="">{{ tr("全部结果") }}</option>
          <option value="success">{{ tr("成功") }}</option>
          <option value="failure">{{ tr("失败") }}</option>
        </select>
      </div>

      <div v-if="loginRecordsLoading" class="grid min-h-36 place-items-center">
        <span class="loading loading-spinner loading-md"></span>
      </div>
      <div v-else-if="loginRecordsFailed" class="grid min-h-36 place-items-center rounded-field bg-base-200 text-sm opacity-60"> {{ tr("登录记录加载失败") }} </div>
      <div v-else-if="loginRecords.length === 0" class="grid min-h-36 place-items-center rounded-field bg-base-200 text-sm opacity-60"> {{ tr("暂无登录记录") }} </div>
      <div v-else class="overflow-x-auto">
        <table class="table">
          <thead>
            <tr>
              <th>{{ tr("时间") }}</th>
              <th>{{ tr("结果") }}</th>
              <th>{{ tr("认证方式") }}</th>
              <th>{{ tr("来源 IP") }}</th>
              <th>{{ tr("说明") }}</th>
              <th>{{ tr("登录设备") }}</th>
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
        <span class="opacity-60">{{ tr("共") }} {{ loginPagination.total }} {{ tr("条，第") }} {{ loginPagination.page }} / {{ loginPagination.totalPages }} {{ tr("页") }}</span>
        <div class="join">
          <button class="btn btn-sm join-item" :disabled="loginPagination.page <= 1 || loginRecordsLoading" @click="fetchLoginRecords(loginPagination.page - 1)">{{ tr("上一页") }}</button>
          <button class="btn btn-sm join-item" :disabled="loginPagination.page >= loginPagination.totalPages || loginRecordsLoading" @click="fetchLoginRecords(loginPagination.page + 1)">{{ tr("下一页") }}</button>
        </div>
      </div>
    </div>

    <UserSearchHistoryCard
      ref="searchHistoryCard"
      endpoint="/api/user/search-history"
      :show-admin-fields="(currentAccess?.role ?? userInfo.role) === 1"
      @error="(title, description) => pushAlert('error', title, description, 7000)"
    />
  </div>
</template>
