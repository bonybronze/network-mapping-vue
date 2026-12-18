<script setup>
import { computed, nextTick, onBeforeUnmount, ref, useId } from 'vue'
import { tr } from '../i18n/index.js'
import http from '@/utils/http'

const fieldId = useId()
const dialog = ref(null)
const input = ref(null)
const credential = ref('')
const method = ref('password')
const methods = ref(null)
const error = ref('')
const loading = ref(false)
const saving = ref(false)
const busy = computed(() => loading.value || saving.value)
let resolveVerification
let activePurpose
let verified = false

function finish() {
  const resolve = resolveVerification
  resolveVerification = undefined
  activePurpose = undefined
  credential.value = ''
  methods.value = null
  error.value = ''
  loading.value = false
  resolve?.(verified)
  verified = false
}

async function selectMethod(value) {
  method.value = value
  credential.value = ''
  error.value = ''
  await nextTick()
  input.value?.focus()
}

async function loadMethods(resolve) {
  try {
    const { data } = await http.get('/api/user/security/verification-methods')
    if (resolveVerification !== resolve) return
    methods.value = data.data
    loading.value = false
    await selectMethod('password')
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

async function submit() {
  if (busy.value || !methods.value) return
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

onBeforeUnmount(finish)
defineExpose({ verify })
</script>

<template>
  <dialog ref="dialog" class="modal" @cancel="saving && $event.preventDefault()" @close="finish">
    <form class="modal-box w-[calc(100vw-2rem)] max-w-md" @submit.prevent="submit">
      <h3 class="text-lg font-semibold">{{ tr('重新验证身份') }}</h3>
      <p v-if="error" role="alert" class="alert alert-error mt-4">{{ error }}</p>
      <span v-if="loading" class="loading loading-spinner mt-4" role="status" :aria-label="tr('加载中')"></span>
      <fieldset v-if="methods" class="fieldset mt-4">
        <label class="fieldset-legend" :for="fieldId">{{ tr(method === 'password' ? '当前密码' : '双因素验证码') }}</label>
        <input v-if="method === 'password'" :id="fieldId" ref="input" v-model="credential" class="input input-bordered w-full" type="password" autocomplete="current-password" required maxlength="256" :disabled="saving" />
        <label v-else class="otp otp-joined">
          <span v-for="digit in 6" :key="digit"></span>
          <input :id="fieldId" ref="input" v-model="credential" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]{6}" required :disabled="saving" />
        </label>
      </fieldset>
      <p v-if="methods && method === 'totp'" class="text-xs opacity-60">{{ tr('如果刚用过验证码，请等待认证器显示下一枚验证码。') }}</p>
      <div class="modal-action">
        <button type="button" class="btn" :disabled="saving" @click="dialog.close()">{{ tr('取消') }}</button>
        <button type="submit" class="btn btn-neutral" :disabled="busy || !methods">{{ tr('验证') }}</button>
      </div>
      <div v-if="methods?.totp" class="mt-3 flex justify-end">
        <button v-if="method === 'password'" type="button" class="link text-sm" :disabled="saving" @click="selectMethod('totp')">{{ tr('使用2FA') }}</button>
        <button v-else type="button" class="link text-sm" :disabled="saving" @click="selectMethod('password')">{{ tr('使用密码') }}</button>
      </div>
    </form>
  </dialog>
</template>
