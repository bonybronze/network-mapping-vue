<script setup>
import { computed, onMounted } from 'vue'
import { useRoute } from 'vue-router'
import { tr } from '../i18n/index.js'

const CHANNEL_NAME = 'nm-oidc-reauth'
const STORAGE_KEY = 'nm:oidc-reauth-result'

const route = useRoute()
const status = computed(() => (route.query.status === 'ok' ? 'ok' : 'error'))
const code = computed(() => (typeof route.query.code === 'string' ? route.query.code : ''))
const id = computed(() => (typeof route.query.id === 'string' ? route.query.id : ''))

const errorMessages = {
  oidc_auth_time_missing: '身份提供方未返回认证时间（auth_time），无法用于敏感操作重新验证。',
  oidc_auth_time_stale: '身份提供方未执行新的身份认证，请返回原窗口重试。',
  oidc_identity_mismatch: '企业单点登录账号与当前登录会话不一致。',
}

const description = computed(() => {
  if (status.value === 'ok') {
    return tr('身份重新验证已完成，窗口将自动关闭；如未关闭请手动返回原页面。')
  }
  return tr(errorMessages[code.value] || '企业单点登录身份验证未完成，请返回原页面重试。')
})

function closeWindow() {
  window.close()
}

onMounted(() => {
  const payload = {
    type: 'oidc-reauth-result',
    id: id.value,
    status: status.value,
    code: code.value,
    ts: Date.now(),
  }
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const channel = new BroadcastChannel(CHANNEL_NAME)
      channel.postMessage(payload)
      channel.close()
    }
  } catch {
    // Ignore restricted BroadcastChannel environments.
  }
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload))
    localStorage.removeItem(STORAGE_KEY)
  } catch {
    // Ignore storage quota or private mode errors.
  }
  try {
    window.opener?.postMessage(payload, window.location.origin)
  } catch {
    // Ignore cross-origin opener restrictions (COOP).
  }
  if (status.value === 'ok') {
    window.setTimeout(() => {
      window.close()
    }, 600)
  }
})
</script>

<template>
  <main class="flex min-h-screen items-center justify-center bg-base-200 p-4 font-sans">
    <div class="card w-full max-w-md border border-base-300 bg-base-100 shadow-sm">
      <div class="card-body items-center text-center">
        <h1 class="card-title text-lg">
          {{ status === 'ok' ? tr('企业单点登录验证成功') : tr('企业单点登录验证失败') }}
        </h1>
        <p class="mt-2 text-sm opacity-75">{{ description }}</p>
        <div class="card-actions mt-4">
          <button type="button" class="btn btn-neutral btn-sm" @click="closeWindow">
            {{ tr('关闭窗口') }}
          </button>
        </div>
      </div>
    </div>
  </main>
</template>
