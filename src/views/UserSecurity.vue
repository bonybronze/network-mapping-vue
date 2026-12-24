<script setup>
import { tr } from '../i18n/index.js'

import { computed, inject, onMounted, ref, useId } from 'vue'
import { useRoute } from 'vue-router'
import VueQrcode from 'vue-qrcode'
import AppAlert from '@/components/AppAlert.vue'
import CapsLockIndicator from '@/components/CapsLockIndicator.vue'
import ConfirmDialog from '@/components/ConfirmDialog.vue'
import IpGroupInput from '@/components/IpGroupInput.vue'
import { ipValues } from '@/utils/ipEntries'
import { useCapsLock } from '@/composables/useCapsLock'
import { useUnsavedChanges } from '@/composables/useUnsavedChanges'
import http, { clearSessionToken } from '@/utils/http'
import AccessVerification from '@/components/AccessVerification.vue'
import { withAccountVerification } from '@/utils/accountVerification.js'

const verification = ref(null)
const { focusField: focusCapsLockField, updateCapsLock, clearCapsLock, isCapsLockActive } = useCapsLock()
const isAdmin = inject('isAdmin', ref(false))
const route = useRoute()
const oidcInvitation = computed(() => typeof route.query.oidc_invitation === 'string' ? route.query.oidc_invitation : '')
const oidcBusy = ref(false)
const oidcBinding = ref(null)

async function fetchOidcBinding() {
  try {
    const { data } = await http.get('/api/user/security/oidc')
    oidcBinding.value = data.data
  } catch (error) {
    pushAlert('error', tr('企业身份状态加载失败'), error.response?.data?.message)
  }
}

async function bindOidc(invitation) {
  if (oidcBusy.value) return
  oidcBusy.value = true
  try {
    const response = await withAccountVerification(
      () => http.post('/api/user/security/oidc', invitation ? { id: invitation } : {}),
      purpose => verification.value.verify(purpose), 'oidc_link',
    )
    if (response) window.location.assign(response.data.data.url)
  } catch (error) {
    pushAlert('error', tr('企业单点登录失败'), error.response?.data?.message)
  } finally {
    oidcBusy.value = false
  }
}

const formFieldId = useId()
const isLoading = ref(true)
const twoFactorEnabled = ref(false)
const twoFactorBound = ref(false)
const twoFactorQrContent = ref('')
const twoFactorVerificationCode = ref('')
const twoFactorConfirming = ref(false)
const twoFactorStarting = ref(false)
const copied = ref(false)
const alerts = ref([])
const currentPassword = ref('')
const newPassword = ref('')
const confirmPassword = ref('')
const passwordSaving = ref(false)
const passwordDialogRef = ref(null)
const canChangePassword = ref(null)
const allowlistLoading = ref(true)
const allowlistSaving = ref(false)
const allowlistText = ref('')
const savedAllowlistText = ref('')
const allowlistGroupIds = ref([]), allowlistGroups = ref([]), allowlistPicker = ref(null), allowlistPending = ref(false), allowlistFailed = ref(false)
const currentIp = ref('')
const maximumAllowlistEntries = ref(64)
const supportsIpGroups = ref(false)
const allowlistValid = ref(true)

const allowlistEntries = computed(() => ipValues(allowlistText.value))
const allowlistDirty = computed(() => allowlistPending.value || JSON.stringify([allowlistText.value, allowlistGroupIds.value]) !== savedAllowlistText.value)
const allowlistEnabled = computed(() => allowlistEntries.value.length > 0 || allowlistGroupIds.value.length > 0)
const allowlistTooLarge = computed(() => allowlistEntries.value.length > maximumAllowlistEntries.value)

const twoFactorStatus = computed(() => {
  if (!twoFactorEnabled.value) return tr("关闭")
  return twoFactorBound.value ? tr("已绑定") : tr("未绑定")
})

const showTwoFactorBinding = computed(() => twoFactorEnabled.value && !twoFactorBound.value)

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
  alerts.value = alerts.value.filter((a) => a.id !== id)
}

function openPasswordDialog() {
  passwordDialogRef.value?.showModal()
}

function resetPasswordForm() {
  currentPassword.value = ''
  newPassword.value = ''
  confirmPassword.value = ''
}

function closePasswordDialog() {
  if (!passwordSaving.value) passwordDialogRef.value?.close()
}

async function changePassword() {
  if (passwordSaving.value) return
  if (!currentPassword.value) {
    pushAlert('error', tr("无法修改密码"), tr("请输入当前密码。"))
    return
  }
  if (newPassword.value.length < 12 || newPassword.value.length > 128) {
    pushAlert('error', tr("无法修改密码"), tr("新密码长度必须在 12 到 128 个字符之间。"))
    return
  }
  if (newPassword.value !== confirmPassword.value) {
    pushAlert('error', tr("无法修改密码"), tr("两次输入的新密码不一致。"))
    return
  }
  if (currentPassword.value === newPassword.value) {
    pushAlert('error', tr("无法修改密码"), tr("新密码不能与当前密码相同。"))
    return
  }

  passwordSaving.value = true
  try {
    const response = await http.post('/api/user/password/update', {
      current_password: currentPassword.value,
      new_password: newPassword.value,
    }, {
      validateStatus: () => true,
    })
    if (response.status === 200 && response.data?.success === true) {
      currentPassword.value = ''
      newPassword.value = ''
      confirmPassword.value = ''
      clearSessionToken()
      pushAlert('success', tr("密码已修改"), tr("登录会话已失效，即将跳转至登录页。"), 3000)
      window.setTimeout(() => {
        window.location.href = '/login'
      }, 1000)
    } else {
      pushAlert('error', tr("密码修改失败"), response.data?.message || tr("请检查当前密码后重试。"))
    }
  } catch (error) {
    console.error('change password failed', error)
    pushAlert('error', tr("密码修改请求失败"), tr("请检查网络连接后重试。"))
  } finally {
    passwordSaving.value = false
  }
}

function redirectToLoginAfterSessionInvalidation(message) {
  clearSessionToken()
  pushAlert('success', tr("登录已失效"), message, 3000)
  window.setTimeout(() => {
    window.location.href = '/login'
  }, 1000)
}

async function fetchTotpStatus() {
  try {
    const response = await http.get('/api/totp/get')
    if (response.data?.success === true) {
      twoFactorBound.value = true
      twoFactorEnabled.value = true
    }
  } catch (error) {
    console.error('fetch TOTP status failed', error)
    pushAlert('error', tr("2FA 状态获取失败"), tr("请稍后刷新页面重试。"))
  } finally {
    isLoading.value = false
  }
}

async function fetchPasswordAvailability() {
  try {
    const { data } = await http.get('/api/user/security/verification-methods')
    canChangePassword.value = data.data.password_change_allowed
  } catch (error) {
    pushAlert('error', tr('身份验证方式加载失败'), error.response?.data?.message)
  }
}

function applyAllowlistResponse(response) {
  const entries = Array.isArray(response.data?.data?.entries) ? response.data.data.entries : []
  const text = entries.join('\n')
  allowlistText.value = text
  allowlistGroupIds.value = response.data.data.groupIds || []
  allowlistGroups.value = response.data.data.groups || []
  savedAllowlistText.value = JSON.stringify([text, allowlistGroupIds.value])
  allowlistPending.value = false
  allowlistPicker.value?.resetSearch()
  currentIp.value = response.data?.data?.currentIp || ''
  maximumAllowlistEntries.value = Number(response.data?.limits?.maximumEntries) || 64
  supportsIpGroups.value = Number(response.data?.limits?.maximumGroups) > 0 && Array.isArray(response.data.data.groupIds)
  allowlistValid.value = response.data.data.valid !== false
}

async function fetchLoginAllowlist() {
  allowlistLoading.value = true
  allowlistFailed.value = false
  try {
    const response = await http.get('/api/user/security/login-ip-allowlist')
    if (response.data?.success !== true || !Array.isArray(response.data?.data?.entries) || (response.data.data.groupIds !== undefined && !Array.isArray(response.data.data.groupIds))) {
      throw new Error(tr("服务器未返回有效登录白名单"))
    }
    applyAllowlistResponse(response)
  } catch (error) {
    allowlistFailed.value = true
    console.error('fetch login IP allowlist failed', error)
    pushAlert('error', tr("登录白名单加载失败"), error.response?.data?.message || tr("请稍后刷新页面重试。"))
  } finally {
    allowlistLoading.value = false
  }
}

function addCurrentIp() {
  if (!currentIp.value || allowlistEntries.value.includes(currentIp.value)) return
  allowlistPicker.value?.addEntries([currentIp.value])
}

async function saveLoginAllowlist() {
  if (allowlistLoading.value || allowlistFailed.value || allowlistSaving.value || allowlistTooLarge.value || !allowlistPicker.value?.commitPending()) return false
  if (allowlistGroupIds.value.length && !supportsIpGroups.value) {
    pushAlert('error', tr('登录白名单保存失败'), tr('服务端尚不支持登录 IP 组引用，请先升级服务端。'))
    return false
  }
  allowlistSaving.value = true
  try {
    const response = await http.put('/api/user/security/login-ip-allowlist', {
      entries: allowlistEntries.value,
      groupIds: allowlistGroupIds.value,
    }, {
      validateStatus: () => true,
    })
    if (response.status !== 200 || response.data?.success !== true) {
      pushAlert('error', tr("登录白名单保存失败"), response.data?.message ? tr(response.data.message) : tr("请检查 IP 和 CIDR 格式后重试。"))
      return false
    }
    applyAllowlistResponse(response)
    pushAlert(
      'success',
      tr("登录白名单已保存"),
      allowlistEnabled.value ? tr("后续登录仅允许白名单内的来源 IP。") : tr("登录来源限制已关闭。"),
      5000
    )
    return true
  } catch (error) {
    console.error('save login IP allowlist failed', error)
    pushAlert('error', tr("登录白名单保存失败"), tr("请检查网络连接后重试。"))
    return false
  } finally {
    allowlistSaving.value = false
  }
}

const confirmDialog = ref(null)
useUnsavedChanges(allowlistDirty, saveLoginAllowlist, confirmDialog)

function withBindingVerification(operation) {
  return withAccountVerification(operation, purpose => verification.value.verify(purpose), 'totp_binding')
}

async function onToggleTwoFactor(event) {
  const checked = event.target.checked

  if (!checked && !twoFactorBound.value) {
    twoFactorEnabled.value = false
    twoFactorQrContent.value = ''
    twoFactorVerificationCode.value = ''
    return
  }

  if (!checked) {
    const username = localStorage.getItem('username') || ''
    try {
      const unbind = () => http.post('/api/totp/unbind', { username }, { validateStatus: () => true })
      const response = await withAccountVerification(unbind, () => verification.value.verify())
      if (!response) return

      if (response.status === 200) {
        twoFactorEnabled.value = false
        twoFactorBound.value = false
        twoFactorQrContent.value = ''
        redirectToLoginAfterSessionInvalidation(tr("2FA 已解绑，所有登录会话均已失效，即将跳转至登录页。"))
      } else if (response.status === 404) {
        twoFactorEnabled.value = true
        pushAlert('error', tr("解绑失败"), tr("未找到对应用户，请稍后重试。"))
      } else if (response.status === 403) {
        twoFactorEnabled.value = true
        pushAlert('error', tr("解绑失败"), tr("权限不足，无法执行此操作。"))
      } else {
        twoFactorEnabled.value = true
        pushAlert('error', tr("解绑失败"), tr("服务器错误，请稍后重试。"))
      }
    } catch (error) {
      console.error('unbind TOTP failed', error)
      twoFactorEnabled.value = true
      pushAlert('error', tr("2FA 解绑请求失败"), tr("请检查网络连接后重试。"))
    } finally {
      event.target.checked = twoFactorEnabled.value
    }
    return
  }

  twoFactorStarting.value = true
  try {
    const response = await withBindingVerification(
      () => http.post('/api/totp/bind', null, { validateStatus: () => true })
    )
    if (!response) return
    if (response.data?.success === true && response.data?.data) {
      twoFactorEnabled.value = true
      twoFactorQrContent.value = response.data.data
    } else {
      twoFactorEnabled.value = false
      pushAlert('error', tr("2FA 绑定初始化失败"), response.data?.message || response.data?.error?.message || tr("服务器未能返回绑定信息，请稍后重试。"))
    }
  } catch (error) {
    console.error('bind TOTP failed', error)
    twoFactorEnabled.value = false
    pushAlert('error', tr("2FA 绑定请求失败"), tr("请检查网络连接后重试。"))
  } finally {
    twoFactorStarting.value = false
    event.target.checked = twoFactorEnabled.value
  }
}

async function copyTwoFactorContent() {
  const text = twoFactorQrContent.value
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

  copied.value = true
  window.setTimeout(() => {
    copied.value = false
  }, 1600)
}

async function confirmTwoFactorBinding() {
  const token = twoFactorVerificationCode.value.trim()
  if (!/^\d{6}$/.test(token)) {
    pushAlert('error', tr("无法确认绑定"), tr("请输入认证器中显示的 6 位验证码。"))
    return
  }

  twoFactorConfirming.value = true
  try {
    const response = await withBindingVerification(
      () => http.post('/api/totp/verify', { token }, { validateStatus: () => true })
    )
    if (!response) return
    if (response.status === 200 && response.data?.success === true) {
      twoFactorBound.value = true
      twoFactorEnabled.value = true
      twoFactorQrContent.value = ''
      twoFactorVerificationCode.value = ''
      redirectToLoginAfterSessionInvalidation(tr("2FA 已绑定，所有登录会话均已失效，请重新登录。"))
    } else {
      pushAlert('error', tr("2FA 绑定确认失败"), response.data?.message || response.data?.error?.message || tr("验证码不正确或绑定已过期，请重新开始。"))
    }
  } catch (error) {
    console.error('confirm TOTP binding failed', error)
    pushAlert('error', tr("2FA 绑定确认请求失败"), tr("请检查网络连接后重试。"))
  } finally {
    twoFactorConfirming.value = false
  }
}

onMounted(() => {
  fetchTotpStatus()
  fetchLoginAllowlist()
  fetchPasswordAvailability()
  fetchOidcBinding()
  if (route.query.oidc === 'bound') pushAlert('success', tr('企业身份已绑定'))
  if (route.query.oidc === 'trial_passed') pushAlert('success', tr('企业登录试登成功'))
  if (route.query.oidc === 'local_failed') pushAlert('error', tr('企业单点登录失败'), tr('请重试或联系管理员。'))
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
      <h1 class="page-title">{{ tr("用户安全") }}</h1>
      <p class="mt-1 text-xs opacity-60">{{ tr("管理当前用户的登录保护、双因素认证和安全验证状态。") }}</p>
    </div>

    <div v-if="oidcInvitation" class="card bg-base-100 card-border border-base-300 mb-5 gap-3 p-4">
      <h2 class="font-semibold">{{ tr('企业单点登录邀请') }}</h2>
      <button class="btn btn-neutral btn-sm self-start" type="button" :disabled="oidcBusy" @click="bindOidc(oidcInvitation)">{{ tr('确认并前往身份提供方') }}</button>
    </div>
    <div v-else-if="oidcBinding?.available" class="card bg-base-100 card-border border-base-300 mb-5 p-4">
      <div class="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h3 class="font-semibold">{{ tr('企业身份') }}</h3>
          <p class="mt-1 text-xs opacity-60">{{ oidcBinding.display_name }} · {{ tr(oidcBinding.bound ? '已绑定' : '未绑定') }}</p>
        </div>
        <button v-if="!oidcBinding.bound" class="btn btn-neutral btn-sm" type="button" :disabled="oidcBusy" @click="bindOidc()">{{ tr('绑定企业身份') }}</button>
      </div>
    </div>

    <div v-if="canChangePassword" class="card bg-base-100 card-border border-base-300 mb-5 p-4">
      <div class="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h3 class="font-semibold">{{ tr("修改密码") }}</h3>
          <p class="mt-1 text-xs opacity-60">{{ tr("修改成功后，当前账户的所有登录会话都会失效，需要重新登录。") }}</p>
        </div>
        <button type="button" class="btn btn-neutral btn-sm" @click="openPasswordDialog">{{ tr("修改密码") }}</button>
      </div>
    </div>
    <div class="card bg-base-100 card-border border-base-300 mb-5 p-4">
      <div class="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <div class="flex items-center gap-2">
            <h3 class="font-semibold">{{ tr("登录 IP 白名单") }}</h3>
            <span class="badge badge-sm" :class="allowlistEnabled ? 'badge-success' : 'badge-ghost'">
              {{ allowlistEnabled ? tr("已启用") : tr("未启用") }}
            </span>
          </div>
          <p class="mt-1 text-xs opacity-60">{{ tr("设置后，仅允许匹配的 IPv4、IPv6 或 CIDR 地址登录。回环地址和内网地址不会自动放行。") }}</p>
        </div>
        <button
          type="button"
          class="btn btn-neutral btn-sm"
          :disabled="allowlistLoading || allowlistFailed || allowlistSaving || !allowlistDirty || allowlistTooLarge"
          @click="saveLoginAllowlist"
        >
          {{ allowlistSaving ? tr("保存中...") : tr("保存白名单") }}
        </button>
      </div>

      <div v-if="allowlistLoading" class="skeleton h-44 w-full rounded-box"></div>
      <div v-else-if="allowlistFailed" class="alert alert-error" role="alert"><span>{{ tr("登录白名单加载失败") }}</span><button type="button" class="btn btn-sm" @click="fetchLoginAllowlist">{{ tr("重试") }}</button></div>
      <div v-else class="space-y-3">
        <div class="flex flex-wrap items-center gap-2 rounded-box bg-base-200 px-3 py-2 text-sm">
          <span class="opacity-60">{{ tr("当前识别 IP") }}</span>
          <code class="min-w-0 break-all font-medium">{{ currentIp || '无法识别' }}</code>
          <button v-if="currentIp" type="button" class="btn btn-ghost btn-xs ml-auto" @click="addCurrentIp">{{ tr("添加当前 IP") }}</button>
        </div>

        <fieldset class="fieldset min-w-0 w-full">
          <legend class="fieldset-legend">{{ tr("允许登录的地址与 IP 组") }}</legend>
          <IpGroupInput ref="allowlistPicker" v-model="allowlistText" v-model:group-ids="allowlistGroupIds" :groups="allowlistGroups" :maximum-entries="maximumAllowlistEntries" :allow-groups="supportsIpGroups" :disabled="allowlistSaving" @pending="allowlistPending = $event" />
        </fieldset>

        <div class="flex flex-wrap justify-between gap-2 text-xs">
          <p class="opacity-60">{{ tr("可添加单个地址、CIDR 或 IP 组；移除全部地址和组后保存表示关闭限制。当前会话不会立即失效。") }}</p>
        </div>
        <p v-if="!allowlistValid" role="alert" class="text-sm text-error">{{ tr('登录白名单组配置无效，后续登录将被拒绝；请调整或移除 IP 组后保存。') }}</p>
        <div v-if="allowlistEnabled && currentIp" class="alert alert-warning py-2 text-sm"> {{ tr("保存前请确认白名单覆盖当前及后续登录所使用的网络；错误设置可能导致账号无法再次登录。") }} </div>
      </div>
    </div>

    <div class="card bg-base-100 card-border border-base-300 p-4">
      <div class="mb-4">
        <h3 class="font-semibold">{{ tr("2FA 设置") }}</h3>
        <p class="mt-1 text-xs opacity-60">{{ tr("启用后，登录时需要额外的身份验证步骤。") }}</p>
      </div>

      <div v-if="isLoading" class="skeleton h-40 w-full rounded-box"></div>

      <div v-else class="divide-y divide-base-300">
        <div class="flex items-center justify-between gap-4 py-3">
          <div>
            <div class="text-sm font-medium">{{ tr("启用 2FA") }}</div>
            <div class="text-xs opacity-60">{{ twoFactorBound && !isAdmin ? tr("仅管理员可以执行此操作。") : tr("控制用户双因素认证相关设置的总开关。") }}</div>
          </div>
          <input type="checkbox" class="toggle" :checked="twoFactorEnabled" :disabled="twoFactorStarting || twoFactorConfirming || (twoFactorBound && !isAdmin)" @change="onToggleTwoFactor" />
        </div>

        <div class="flex items-center justify-between gap-4 py-3">
          <div>
            <div class="text-sm font-medium">{{ tr("2FA 绑定状态") }}</div>
            <div class="text-xs opacity-60">{{ tr("显示当前用户是否已经绑定双因素认证设备。") }}</div>
          </div>
          <span class="badge" :class="twoFactorEnabled && twoFactorBound ? 'badge-success' : 'badge-ghost'">
            {{ twoFactorStatus }}
          </span>
        </div>

        <div v-if="showTwoFactorBinding" class="flex w-full flex-col items-center justify-center py-4 lg:flex-row lg:gap-4">
          <div class="grid shrink-0 place-items-center">
            <div class="rounded-lg border border-base-300 bg-white p-3">
              <vue-qrcode
                :value="twoFactorQrContent"
                :width="160"
                :margin="1"
                type="image/png"
                :color="{ dark: '#000000ff', light: '#ffffffff' }"
              />
            </div>
          </div>

          <div class="divider my-2 lg:divider-horizontal lg:mx-0">OR</div>

          <div class="grid w-full max-w-md place-items-center lg:w-auto">
            <div class="w-full min-w-0">
              <div class="text-sm font-medium">{{ tr("扫码绑定 2FA") }}</div>
              <p class="mt-1 text-xs opacity-60">{{ tr("使用认证器应用扫描左侧二维码，或复制下方测试内容手动添加。") }}</p>

              <div class="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
                <code class="block min-w-0 flex-1 truncate rounded-lg bg-base-200 px-3 py-2 text-xs" :title="twoFactorQrContent">
                  {{ twoFactorQrContent }}
                </code>
                <button type="button" class="btn btn-neutral btn-sm rounded-lg" @click="copyTwoFactorContent">
                  {{ copied ? tr("已复制") : tr("复制") }}
                </button>
              </div>

              <div class="mt-4 flex flex-col gap-2 sm:flex-row sm:items-center">
                <input v-model="twoFactorVerificationCode" inputmode="numeric" autocomplete="one-time-code" maxlength="6" class="input input-bordered w-full" :placeholder="tr(&quot;输入 6 位验证码以确认绑定&quot;)" :disabled="twoFactorConfirming" />
                <button type="button" class="btn btn-neutral shrink-0" :disabled="twoFactorConfirming" @click="confirmTwoFactorBinding">
                  {{ twoFactorConfirming ? tr("确认中...") : tr("确认绑定") }}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>

  <dialog ref="passwordDialogRef" class="modal" @close="resetPasswordForm">
    <form class="modal-box w-[calc(100vw-2rem)] max-w-md" @submit.prevent="changePassword">
      <h3 class="text-lg font-bold">{{ tr("修改密码") }}</h3>
      <p class="py-3 text-sm opacity-70">{{ tr("修改成功后，当前账户的所有登录会话都会失效，需要重新登录。") }}</p>

      <div class="space-y-4">
        <fieldset class="fieldset min-w-0 w-full">
          <legend class="fieldset-legend"><label :for="`${formFieldId}-1`">{{ tr("当前密码") }}</label></legend>
          <div class="relative">
            <input
              :id="`${formFieldId}-1`"
              v-model="currentPassword"
              type="password"
              autocomplete="current-password"
              class="input input-bordered w-full pr-10"
              required
              @focus="focusCapsLockField('current')"
              @keydown="updateCapsLock($event, 'current')"
              @keyup="updateCapsLock($event, 'current')"
              @mousedown="updateCapsLock($event, 'current')"
              @blur="clearCapsLock('current')"
            />
            <CapsLockIndicator
              :visible="isCapsLockActive('current')"
              class="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2"
            />
          </div>
        </fieldset>
        <fieldset class="fieldset min-w-0 w-full">
          <legend class="fieldset-legend"><label :for="`${formFieldId}-2`">{{ tr("新密码") }}</label></legend>
          <div class="relative">
            <input
              :id="`${formFieldId}-2`"
              v-model="newPassword"
              type="password"
              autocomplete="new-password"
              minlength="12"
              maxlength="128"
              class="input input-bordered w-full pr-10"
              required
              @focus="focusCapsLockField('new')"
              @keydown="updateCapsLock($event, 'new')"
              @keyup="updateCapsLock($event, 'new')"
              @mousedown="updateCapsLock($event, 'new')"
              @blur="clearCapsLock('new')"
            />
            <CapsLockIndicator
              :visible="isCapsLockActive('new')"
              class="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2"
            />
          </div>
        </fieldset>
        <fieldset class="fieldset min-w-0 w-full">
          <legend class="fieldset-legend"><label :for="`${formFieldId}-3`">{{ tr("确认新密码") }}</label></legend>
          <div class="relative">
            <input
              :id="`${formFieldId}-3`"
              v-model="confirmPassword"
              type="password"
              autocomplete="new-password"
              minlength="12"
              maxlength="128"
              class="input input-bordered w-full pr-10"
              required
              @focus="focusCapsLockField('confirm')"
              @keydown="updateCapsLock($event, 'confirm')"
              @keyup="updateCapsLock($event, 'confirm')"
              @mousedown="updateCapsLock($event, 'confirm')"
              @blur="clearCapsLock('confirm')"
            />
            <CapsLockIndicator
              :visible="isCapsLockActive('confirm')"
              class="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2"
            />
          </div>
        </fieldset>
      </div>

      <p class="mt-3 text-xs opacity-60">{{ tr("新密码长度为 12 至 128 个字符。") }}</p>
      <div class="modal-action">
        <button type="button" class="btn btn-ghost" :disabled="passwordSaving" @click="closePasswordDialog">{{ tr("取消") }}</button>
        <button type="submit" class="btn btn-neutral" :disabled="passwordSaving">{{ passwordSaving ? tr("修改中...") : tr("确认修改") }}</button>
      </div>
    </form>
    <form method="dialog" class="modal-backdrop">
      <button :disabled="passwordSaving">{{ tr("关闭") }}</button>
    </form>
  </dialog>
  <AccessVerification ref="verification" />
</template>
