<script setup>
import { computed, nextTick, onBeforeUnmount, ref, useId } from 'vue'
import { tr } from '../i18n/index.js'
import CapsLockIndicator from './CapsLockIndicator.vue'
import OtpCodeInput from './OtpCodeInput.vue'
import { useCapsLock } from '@/composables/useCapsLock'
import http from '@/utils/http'

const OIDC_REAUTH_CHANNEL = 'nm-oidc-reauth'
const OIDC_REAUTH_STORAGE_KEY = 'nm:oidc-reauth-result'
const OIDC_REAUTH_ERRORS = {
  oidc_auth_time_missing: '身份提供方未返回认证时间（auth_time），无法用于敏感操作重新验证',
  oidc_auth_time_stale: '身份提供方未执行新的身份认证，请重试',
  oidc_identity_mismatch: '企业单点登录账号与当前登录会话不一致',
}

const { focusField: focusCapsLockField, updateCapsLock, clearCapsLock, isCapsLockActive } = useCapsLock()

const fieldId = useId()
const dialog = ref(null)
const input = ref(null)
const otpInput = ref(null)
const credential = ref('')
const method = ref(null)
const methods = ref(null)
const error = ref('')
const loading = ref(false)
const saving = ref(false)
const sending = ref(false)
const ssoStarting = ref(false)
const ssoWaiting = ref(false)
const ssoPopupUrl = ref('')
const emailSent = ref(false)
const resendSeconds = ref(0)
const busy = computed(() => loading.value || saving.value || sending.value || ssoStarting.value)
const labels = {
  password: '当前密码',
  totp: '双因素验证码',
  email: '邮件验证码',
  sso: '企业单点登录',
}
let resolveVerification
let activePurpose
let verified = false
let deadline = 0
let timer
let reauthChannel = null
let reauthPollTimer = null
let reauthPopup = null
let activeReauthId = ''
let reauthRequestSeq = 0

function cleanupSsoReauth() {
  reauthRequestSeq += 1
  ssoStarting.value = false
  ssoWaiting.value = false
  ssoPopupUrl.value = ''
  activeReauthId = ''
  if (reauthPollTimer) {
    window.clearInterval(reauthPollTimer)
    reauthPollTimer = null
  }
  if (reauthChannel) {
    reauthChannel.close()
    reauthChannel = null
  }
  window.removeEventListener('message', handleReauthMessage)
  window.removeEventListener('storage', handleReauthStorage)
  if (reauthPopup && !reauthPopup.closed) {
    try {
      reauthPopup.close()
    } catch {
      // Ignore cross-origin popup close restrictions.
    }
  }
  reauthPopup = null
}

function focusField() {
  if (method.value === 'password') {
    input.value?.focus()
    return
  }
  if (method.value === 'totp' || method.value === 'email') {
    otpInput.value?.focus()
  }
}

function finish() {
  cleanupSsoReauth()
  const resolve = resolveVerification
  resolveVerification = undefined
  activePurpose = undefined
  credential.value = ''
  method.value = null
  methods.value = null
  error.value = ''
  loading.value = false
  emailSent.value = false
  resolve?.(verified)
  verified = false
}

async function selectMethod(value) {
  cleanupSsoReauth()
  method.value = value
  credential.value = ''
  error.value = ''
  await nextTick()
  focusField()
}

function fallbackMethod(data) {
  if (!data) return null
  if (data.default_method) return data.default_method
  if (data.totp) return 'totp'
  if (data.password) return 'password'
  if (data.email) return 'email'
  if (data.sso) return 'sso'
  return null
}

async function loadMethods(resolve) {
  try {
    const purpose = activePurpose === 'console' ? undefined : activePurpose
    const { data } = await http.get('/api/user/security/verification-methods', { params: { purpose } })
    if (resolveVerification !== resolve) return
    methods.value = data.data
    loading.value = false
    await selectMethod(fallbackMethod(methods.value))
  } catch (failure) {
    if (resolveVerification !== resolve) return
    loading.value = false
    showError(failure)
  }
}

function verify(purpose) {
  if (!dialog.value || resolveVerification) return Promise.resolve(false)
  activePurpose = purpose
  loading.value = true
  dialog.value.showModal()
  return new Promise(resolve => {
    resolveVerification = resolve
    void loadMethods(resolve)
  })
}

function showError(failure) {
  const data = failure?.response?.data
  error.value = data?.message || data?.error?.message || tr('身份验证失败')
}

function updateResendSeconds() {
  resendSeconds.value = Math.max(0, Math.ceil((deadline - Date.now()) / 1000))
  if (!resendSeconds.value) window.clearInterval(timer)
}

async function sendEmail() {
  if (busy.value || resendSeconds.value) return
  sending.value = true
  error.value = ''
  try {
    const purpose = activePurpose === 'console' ? undefined : activePurpose
    const { data } = await http.post('/api/user/security/verification-email', purpose ? { purpose } : {})
    if (!resolveVerification) return
    deadline = Date.now() + data.data.resend_in * 1000
    window.clearInterval(timer)
    timer = window.setInterval(updateResendSeconds, 1000)
    updateResendSeconds()
    emailSent.value = true
    focusField()
  } catch (failure) {
    showError(failure)
  } finally {
    sending.value = false
  }
}

function applyReauthResult(payload) {
  if (!payload || payload.type !== 'oidc-reauth-result' || !ssoWaiting.value) return
  if (activeReauthId && payload.id !== activeReauthId) return
  if (payload.status === 'ok') {
    cleanupSsoReauth()
    verified = true
    dialog.value?.close()
    return
  }
  cleanupSsoReauth()
  error.value = tr(OIDC_REAUTH_ERRORS[payload.code] || '企业单点登录身份验证未完成，请重试')
}

function handleReauthMessage(event) {
  if (event.origin !== window.location.origin) return
  applyReauthResult(event.data)
}

function handleReauthStorage(event) {
  if (event.key !== OIDC_REAUTH_STORAGE_KEY || !event.newValue) return
  try {
    applyReauthResult(JSON.parse(event.newValue))
  } catch {
    // Ignore malformed storage entries.
  }
}

async function pollReauthStatus() {
  if (!ssoWaiting.value || !resolveVerification) return
  try {
    const purpose = activePurpose === 'console' ? undefined : activePurpose
    const { data } = await http.get('/api/user/security/verification-status', { params: { purpose } })
    if (data?.data?.verified && ssoWaiting.value) {
      cleanupSsoReauth()
      verified = true
      dialog.value?.close()
    }
  } catch {
    // Ignore transient polling errors while user is authenticating at IdP.
  }
}

async function startSsoReauth() {
  if (busy.value) return
  cleanupSsoReauth()
  const seq = ++reauthRequestSeq
  error.value = ''
  ssoStarting.value = true
  ssoWaiting.value = true
  const popup = window.open(
    'about:blank',
    'nm-oidc-reauth',
    'width=520,height=680,menubar=no,toolbar=no,status=no,resizable=yes,scrollbars=yes',
  )
  reauthPopup = popup
  try {
    const purpose = activePurpose === 'console' ? undefined : activePurpose
    const { data } = await http.post('/api/user/security/oidc-reauth', purpose ? { purpose } : {})
    if (seq !== reauthRequestSeq || !resolveVerification || method.value !== 'sso') {
      if (popup && !popup.closed) {
        try {
          popup.close()
        } catch {
          // Ignore cross-origin popup close restrictions.
        }
      }
      return
    }
    const url = data?.data?.url
    activeReauthId = data?.data?.reauth_id || ''
    if (!url) throw new Error('missing_reauth_url')
    ssoPopupUrl.value = url
    if (typeof BroadcastChannel !== 'undefined') {
      reauthChannel = new BroadcastChannel(OIDC_REAUTH_CHANNEL)
      reauthChannel.onmessage = event => applyReauthResult(event.data)
    }
    window.addEventListener('message', handleReauthMessage)
    window.addEventListener('storage', handleReauthStorage)
    reauthPollTimer = window.setInterval(() => { void pollReauthStatus() }, 2000)
    if (popup && !popup.closed) {
      popup.location.href = url
      popup.focus()
    }
  } catch (failure) {
    if (seq !== reauthRequestSeq) return
    cleanupSsoReauth()
    showError(failure)
  } finally {
    if (seq === reauthRequestSeq) {
      ssoStarting.value = false
    }
  }
}

async function submit() {
  if (busy.value || !method.value || method.value === 'sso') return
  saving.value = true
  error.value = ''
  try {
    const credentials = { [method.value]: credential.value }
    if (activePurpose === 'console') {
      await http.post('/api/open-platform/step-up', credentials)
    } else if (activePurpose) {
      await http.post('/api/user/security/verify', { ...credentials, purpose: activePurpose })
    } else {
      await http.post('/api/access/verify', credentials)
    }
    verified = true
    dialog.value?.close()
  } catch (failure) {
    showError(failure)
  } finally {
    saving.value = false
  }
}

onBeforeUnmount(() => {
  window.clearInterval(timer)
  finish()
})
defineExpose({ verify })
</script>

<template>
  <dialog ref="dialog" class="modal" @cancel="(saving || sending) && $event.preventDefault()" @close="finish">
    <form class="modal-box w-[calc(100vw-2rem)] max-w-md" @submit.prevent="submit">
      <h3 class="text-lg font-semibold">{{ tr('重新验证身份') }}</h3>
      <p v-if="error" role="alert" class="alert alert-error mt-4">{{ error }}</p>
      <span v-if="loading" class="loading loading-spinner mt-4" role="status" :aria-label="tr('加载中')"></span>
      <p v-if="methods && !method" class="mt-4 text-sm">{{ tr('当前账户没有可用的二次验证方式，请联系管理员。') }}</p>
      <div v-if="methods && method === 'sso'" class="mt-4 space-y-3">
        <p class="text-sm opacity-80">{{ tr('将打开企业单点登录页面重新验证当前账号身份，验证完成后自动继续操作。') }}</p>
        <div class="flex flex-wrap items-center gap-2">
          <button type="button" class="btn btn-neutral btn-sm" :disabled="busy" @click="startSsoReauth">
            <span v-if="ssoWaiting" class="loading loading-spinner loading-xs"></span>
            {{ ssoWaiting ? tr('等待企业单点登录验证…') : tr('前往企业单点登录验证') }}
          </button>
          <a
            v-if="ssoWaiting && ssoPopupUrl"
            :href="ssoPopupUrl"
            target="_blank"
            rel="noopener"
            class="link text-xs"
          >{{ tr('未弹出窗口？点此手动打开') }}</a>
        </div>
      </div>
      <fieldset v-if="methods && method && method !== 'sso'" class="fieldset mt-4">
        <label class="fieldset-legend" :for="fieldId" @click="method !== 'password' && ($event.preventDefault(), otpInput?.focus())">{{ tr(labels[method]) }}</label>
        <div v-if="method === 'password'" class="relative">
          <input
            :id="fieldId"
            ref="input"
            v-model="credential"
            class="input input-bordered w-full pr-10"
            type="password"
            autocomplete="current-password"
            required
            maxlength="256"
            :disabled="saving"
            @focus="focusCapsLockField('verify')"
            @keydown="updateCapsLock($event, 'verify')"
            @keyup="updateCapsLock($event, 'verify')"
            @mousedown="updateCapsLock($event, 'verify')"
            @blur="clearCapsLock('verify')"
          />
          <CapsLockIndicator
            :visible="isCapsLockActive('verify')"
            class="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2"
          />
        </div>
        <OtpCodeInput
          v-else
          :id="fieldId"
          ref="otpInput"
          v-model="credential"
          :label="tr(labels[method])"
          :disabled="saving"
          required
        />
        <div v-if="method === 'email'" class="mt-2 flex flex-wrap items-center gap-2">
          <button type="button" class="btn btn-sm" :disabled="busy || resendSeconds > 0" @click="sendEmail">
            {{ resendSeconds ? tr('{0} 秒后可重发', [resendSeconds]) : tr('发送验证码') }}
          </button>
          <span v-if="emailSent" role="status">{{ tr('验证码已发送到你的账户邮箱。') }}</span>
        </div>
      </fieldset>
      <p v-if="methods && method === 'totp'" class="text-xs opacity-60">{{ tr('如果刚用过验证码，请等待认证器显示下一枚验证码。') }}</p>
      <div class="modal-action">
        <button type="button" class="btn" :disabled="saving || sending" @click="dialog.close()">{{ tr('取消') }}</button>
        <button v-if="method !== 'sso'" type="submit" class="btn btn-neutral" :disabled="busy || !methods || !method">{{ tr('验证') }}</button>
      </div>
      <div v-if="methods" class="mt-3 flex flex-wrap justify-end gap-4 empty:hidden">
        <button v-if="methods.totp && method !== 'totp'" type="button" class="link text-sm" :disabled="busy" @click="selectMethod('totp')">{{ tr('使用2FA') }}</button>
        <button v-if="methods.password && method !== 'password'" type="button" class="link text-sm" :disabled="busy" @click="selectMethod('password')">{{ tr('使用密码') }}</button>
        <button v-if="methods.email && method !== 'email'" type="button" class="link text-sm" :disabled="busy" @click="selectMethod('email')">{{ tr('使用邮件验证码') }}</button>
        <button v-if="methods.sso && method !== 'sso'" type="button" class="link text-sm" :disabled="busy" @click="selectMethod('sso')">{{ tr('使用企业单点登录') }}</button>
      </div>
    </form>
  </dialog>
</template>
