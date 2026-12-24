<script setup>
import { computed, nextTick, onBeforeUnmount, ref, useId } from 'vue'
import { tr } from '../i18n/index.js'
import CapsLockIndicator from './CapsLockIndicator.vue'
import OtpCodeInput from './OtpCodeInput.vue'
import { useCapsLock } from '@/composables/useCapsLock'
import http from '@/utils/http'

const { focusField: focusCapsLockField, updateCapsLock, clearCapsLock, isCapsLockActive } = useCapsLock()

const fieldId = useId()
const dialog = ref(null)
const input = ref(null)
const otpInput = ref(null)
const credential = ref('')
const method = ref('password')
const methods = ref(null)
const error = ref('')
const loading = ref(false)
const saving = ref(false)
const sending = ref(false)
const emailSent = ref(false)
const resendSeconds = ref(0)
const busy = computed(() => loading.value || saving.value || sending.value)
const labels = {
  password: '当前密码',
  totp: '双因素验证码',
  email: '邮件验证码',
}
let resolveVerification
let activePurpose
let verified = false
let deadline = 0
let timer

function focusField() {
  if (method.value === 'password') {
    input.value?.focus()
    return
  }
  otpInput.value?.focus()
}

function finish() {
  const resolve = resolveVerification
  resolveVerification = undefined
  activePurpose = undefined
  credential.value = ''
  methods.value = null
  error.value = ''
  loading.value = false
  emailSent.value = false
  resolve?.(verified)
  verified = false
}

async function selectMethod(value) {
  method.value = value
  credential.value = ''
  error.value = ''
  await nextTick()
  focusField()
}

async function loadMethods(resolve) {
  try {
    const purpose = activePurpose === 'console' ? undefined : activePurpose
    const { data } = await http.get('/api/user/security/verification-methods', { params: { purpose } })
    if (resolveVerification !== resolve) return
    methods.value = data.data
    loading.value = false
    await selectMethod(methods.value.default_method)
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

async function submit() {
  if (busy.value || !method.value) return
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
      <fieldset v-if="methods && method" class="fieldset mt-4">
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
        <button type="submit" class="btn btn-neutral" :disabled="busy || !methods || !method">{{ tr('验证') }}</button>
      </div>
      <div v-if="methods" class="mt-3 flex flex-wrap justify-end gap-4 empty:hidden">
        <button v-if="methods.totp && method !== 'totp'" type="button" class="link text-sm" :disabled="busy" @click="selectMethod('totp')">{{ tr('使用2FA') }}</button>
        <button v-if="methods.password && method !== 'password'" type="button" class="link text-sm" :disabled="busy" @click="selectMethod('password')">{{ tr('使用密码') }}</button>
        <button v-if="methods.email && method !== 'email'" type="button" class="link text-sm" :disabled="busy" @click="selectMethod('email')">{{ tr('使用邮件验证码') }}</button>
      </div>
    </form>
  </dialog>
</template>
