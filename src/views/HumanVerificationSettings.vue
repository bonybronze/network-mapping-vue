<script setup>
import { computed, onBeforeUnmount, onMounted, ref, useId } from 'vue'
import { Check, ChevronDown, CircleX, Copy, RotateCw, SquarePen } from '@lucide/vue'
import { tr } from '@/i18n'
import AppAlert from '@/components/AppAlert.vue'
import ConfirmDialog from '@/components/ConfirmDialog.vue'
import HelpTooltip from '@/components/HelpTooltip.vue'
import { useUnsavedChanges } from '@/composables/useUnsavedChanges'
import http from '@/utils/http'
import { settingsForm, settingsPayload, validateSettings } from '@/utils/humanVerificationSettings.js'

const fieldId = useId()
const confirmDialog = ref(null)
const endpoint = '/api/config/human-verification'
const form = ref(null)
const saved = ref('')
const savedProvider = ref('none')
const savedSecretConfigured = ref(false)
const editing = ref(false)
const advancedOpen = ref(false)
const loading = ref(true)
const saving = ref(false)
const forbidden = ref(false)
const failed = ref(false)
const conflict = ref(false)
const alert = ref(null)
const copiedKey = ref('')
let copyTimer = null

const dirty = computed(() => editing.value && !!form.value && JSON.stringify(form.value) !== saved.value)
const problem = computed(() => (form.value ? validateSettings(form.value) : ''))

function providerLabel(provider) {
  if (provider === 'turnstile') return 'Cloudflare Turnstile'
  if (provider === 'recaptcha') return 'Google reCAPTCHA'
  if (provider === 'geetest') return tr('极验 Geetest v4')
  return tr('未启用')
}

const isGeetest = computed(() => form.value?.provider === 'geetest')
const publicKeyLabel = computed(() => (isGeetest.value ? 'Captcha ID' : 'Site Key'))
const secretKeyLabel = computed(() => (isGeetest.value ? 'Captcha Key' : 'Secret Key'))
const siteKeyPlaceholder = computed(() => {
  if (form.value?.provider === 'recaptcha') return tr('填写 Google reCAPTCHA Site Key')
  if (form.value?.provider === 'geetest') return tr('填写极验 Geetest Captcha ID')
  return tr('填写 Turnstile Site Key')
})
const secretKeyPlaceholder = computed(() => {
  if (form.value?.secret_key_configured) return tr('留空保留当前 Secret')
  if (form.value?.provider === 'recaptcha') return tr('填写 Google reCAPTCHA Secret Key')
  if (form.value?.provider === 'geetest') return tr('填写极验 Geetest Captcha Key')
  return tr('填写 Turnstile Secret Key')
})

let disposed = false
let readController

function apply(data) {
  form.value = settingsForm(data)
  saved.value = JSON.stringify(form.value)
  savedProvider.value = form.value.provider
  savedSecretConfigured.value = form.value.secret_key_configured
  editing.value = false
  conflict.value = false
}

function toggleEdit() {
  if (loading.value || saving.value || forbidden.value || failed.value) return
  if (editing.value) {
    if (form.value) form.value.secret_key = ''
    if (saved.value) form.value = JSON.parse(saved.value)
    editing.value = false
    conflict.value = false
    return
  }
  editing.value = true
}

async function copyValue(value, key) {
  if (!value) return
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
    alert.value = { type: 'error', title: tr('浏览器不允许复制，请手动选择文本。') }
    return
  }
  copiedKey.value = key
  if (copyTimer) clearTimeout(copyTimer)
  copyTimer = setTimeout(() => {
    if (copiedKey.value === key) copiedKey.value = ''
  }, 1600)
}

async function load() {
  if (saving.value || (dirty.value && !await confirmDialog.value.ask({
    message: tr('重新加载会放弃未保存的修改，是否继续？'),
    confirmText: tr('放弃修改'),
    danger: true,
  }))) return
  readController?.abort()
  const controller = new AbortController()
  readController = controller
  loading.value = true
  failed.value = false
  try {
    const response = await http.get(endpoint, { signal: controller.signal, timeout: 10000 })
    if (disposed || controller.signal.aborted) return
    if (response.data?.success !== true) throw new Error(tr('配置读取失败'))
    apply(response.data.data)
    forbidden.value = false
  } catch (error) {
    if (disposed || controller.signal.aborted) return
    failed.value = true
    forbidden.value = error.response?.status === 403
  } finally {
    if (!disposed && !controller.signal.aborted) loading.value = false
  }
}

async function save() {
  if (!editing.value || saving.value || loading.value || forbidden.value || failed.value || conflict.value || !dirty.value || problem.value) return false
  saving.value = true
  alert.value = null
  try {
    const response = await http.put(endpoint, settingsPayload(form.value))
    if (disposed) return false
    if (response.data?.success !== true) throw new Error(tr('配置保存失败'))
    apply(response.data.data)
    alert.value = {
      type: 'success',
      get title() { return tr('登录保护已保存') },
      get description() { return tr('新的密码登录将使用当前设置。已打开的登录页请刷新后重试。') },
    }
    return true
  } catch (error) {
    if (disposed) return false
    conflict.value = error.response?.status === 409
    forbidden.value = error.response?.status === 403
    if (forbidden.value && form.value) form.value.secret_key = ''
    alert.value = {
      type: 'error',
      get title() { return tr('登录保护保存失败') },
      description: conflict.value
        ? tr('配置已被其他管理员更新。请重新加载后再修改，当前输入尚未保存。')
        : error.response?.data?.message || tr('请检查网络连接后重试。'),
    }
    return false
  } finally {
    if (!disposed) saving.value = false
  }
}

useUnsavedChanges(dirty, save, confirmDialog)
onMounted(load)
onBeforeUnmount(() => {
  disposed = true
  readController?.abort()
  if (form.value) form.value.secret_key = ''
  if (copyTimer) clearTimeout(copyTimer)
})
</script>

<template>
  <div class="page-shell space-y-5">
    <ConfirmDialog ref="confirmDialog" />
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h1 class="page-title">{{ tr('登录保护') }}</h1>
        <p class="mt-1 text-sm opacity-65">{{ tr('配置密码登录的人机验证。保存后应用于新的登录，现有会话和两步验证沿用原有规则。') }}</p>
      </div>
      <button type="button" class="btn btn-ghost btn-sm" :disabled="loading || saving" @click="load">
        <RotateCw :size="15" aria-hidden="true" />
        {{ tr('重新加载') }}
      </button>
    </div>

    <AppAlert v-if="alert" :type="alert.type" :title="alert.title" :description="alert.description" @close="alert = null" />
    <p v-if="loading" role="status"><span class="loading loading-spinner loading-sm" /> {{ tr('正在加载登录保护配置…') }}</p>
    <div v-else-if="forbidden" class="alert alert-error" role="alert">{{ tr('仅管理员可以查看和修改登录保护。') }}</div>
    <div v-else-if="failed" class="alert alert-error" role="alert">{{ tr('配置加载失败，请重新加载。加载成功前无法修改设置。') }}</div>

    <template v-else-if="form">
      <!-- Summary Status Card -->
      <div class="card gap-4 border border-base-300 bg-base-100 p-5">
        <dl class="grid flex-1 grid-cols-1 gap-4 sm:grid-cols-3 sm:divide-x sm:divide-base-300">
          <div class="sm:pr-5">
            <dt class="text-xs opacity-60">{{ tr('验证服务') }}</dt>
            <dd class="mt-1 font-semibold" :class="savedProvider !== 'none' ? 'text-2xl' : 'text-base opacity-70'">{{ providerLabel(savedProvider) }}</dd>
          </div>
          <div class="sm:px-5">
            <dt class="text-xs opacity-60">{{ tr('配置修订') }}</dt>
            <dd class="mt-1 text-2xl font-semibold tabular-nums">{{ form.revision }}</dd>
          </div>
          <div class="sm:pl-5">
            <dt class="text-xs opacity-60">{{ secretKeyLabel }}</dt>
            <dd class="mt-1 text-base font-semibold" :class="savedSecretConfigured ? 'text-success' : 'opacity-70'">{{ savedSecretConfigured ? tr('已配置') : tr('未配置') }}</dd>
          </div>
        </dl>
      </div>

      <!-- Main Config Card -->
      <form class="card gap-4 border border-base-300 bg-base-100 p-5" @submit.prevent="save">
        <div class="flex flex-wrap items-center justify-between gap-3 border-b border-base-300 pb-4">
          <div class="flex flex-wrap items-center gap-2">
            <h2 class="text-lg font-semibold">{{ tr('人机验证') }}</h2>
            <span class="badge badge-sm" :class="savedProvider === 'none' ? 'badge-ghost' : 'badge-soft badge-success'">{{ savedProvider === 'none' ? tr('当前未启用') : `${tr('当前已启用')} ${providerLabel(savedProvider)}` }}</span>
          </div>
          <button type="button" class="btn btn-ghost btn-sm" :disabled="saving" @click="toggleEdit">
            <CircleX v-if="editing" :size="15" aria-hidden="true" />
            <SquarePen v-else :size="15" aria-hidden="true" />
            {{ tr(editing ? '取消编辑' : '编辑配置') }}
          </button>
        </div>

        <Transition name="edit-fade" mode="out-in">
          <fieldset :key="editing ? 'edit' : 'view'" class="grid min-w-0 gap-4 sm:grid-cols-2" :disabled="saving">
          <fieldset class="fieldset min-w-0">
            <legend class="fieldset-legend">
              <HelpTooltip :content="tr('关闭时不加载外部验证组件；开启后每次密码登录都须完成验证。')">
                <label :for="`${fieldId}-provider`" class="cursor-help">{{ tr('验证服务') }}</label>
              </HelpTooltip>
            </legend>
            <select v-if="editing" :id="`${fieldId}-provider`" v-model="form.provider" class="select select-bordered w-full">
              <option value="none">{{ tr('关闭') }}</option>
              <option value="turnstile">Cloudflare Turnstile</option>
              <option value="recaptcha">Google reCAPTCHA</option>
              <option value="geetest">{{ tr('极验 Geetest v4') }}</option>
            </select>
            <div v-else :id="`${fieldId}-provider`" class="flex min-h-10 w-full items-center rounded-field bg-base-200 px-3 py-2 text-sm">{{ providerLabel(form.provider) }}</div>
          </fieldset>

          <fieldset class="fieldset min-w-0">
            <legend class="fieldset-legend">
              <HelpTooltip :content="tr('用于登录页小组件的公开密钥。')">
                <label :for="`${fieldId}-site-key`" class="cursor-help">{{ publicKeyLabel }}</label>
              </HelpTooltip>
            </legend>
            <input v-if="editing" :id="`${fieldId}-site-key`" v-model="form.site_key" class="input input-bordered w-full font-mono" autocomplete="off" maxlength="256" :placeholder="siteKeyPlaceholder" />
            <div v-else :id="`${fieldId}-site-key`" class="flex min-h-10 w-full items-center gap-2 rounded-field bg-base-200 px-3 text-sm" :class="form.site_key ? 'py-1.5 pr-1.5' : 'py-2'">
              <span class="min-w-0 flex-1 break-all font-mono" :class="form.site_key ? 'select-all' : ''">{{ form.site_key || '—' }}</span>
              <button v-if="form.site_key" type="button" class="btn btn-ghost btn-xs btn-square shrink-0" :aria-label="tr(copiedKey === 'site-key' ? '已复制' : '复制')" :title="tr(copiedKey === 'site-key' ? '已复制' : '复制')" @click="copyValue(form.site_key, 'site-key')">
                <Check v-if="copiedKey === 'site-key'" :size="14" class="text-success" aria-hidden="true" />
                <Copy v-else :size="14" aria-hidden="true" />
              </button>
            </div>
          </fieldset>

          <fieldset class="fieldset min-w-0">
            <legend class="fieldset-legend w-full justify-between">
              <HelpTooltip :content="tr('仅用于服务端验证，加密保存，保存后不会回显。')">
                <label :for="`${fieldId}-secret`" class="cursor-help">{{ secretKeyLabel }}</label>
              </HelpTooltip>
              <span class="badge badge-sm badge-ghost">{{ form.secret_key_configured ? tr('已配置') : tr('未配置') }}</span>
            </legend>
            <template v-if="editing">
              <input :id="`${fieldId}-secret`" v-model="form.secret_key" type="password" class="input input-bordered w-full" autocomplete="new-password" maxlength="2048" :disabled="form.clear_secret" :placeholder="secretKeyPlaceholder" />
              <label v-if="form.secret_key_configured" class="mt-2 flex cursor-pointer items-center gap-2 text-sm">
                <input v-model="form.clear_secret" type="checkbox" class="checkbox checkbox-sm" :disabled="!!form.secret_key" />
                {{ tr('清除已保存的 Secret') }}
              </label>
            </template>
            <div v-else :id="`${fieldId}-secret`" class="flex min-h-10 w-full items-center rounded-field bg-base-200 px-3 py-2 text-sm opacity-75">
              {{ form.secret_key_configured ? tr('已配置（加密保存，不回显）') : tr('未配置') }}
            </div>
          </fieldset>

          <fieldset v-if="!isGeetest" class="fieldset min-w-0">
            <legend class="fieldset-legend">
              <HelpTooltip :content="tr('每行一个，最多 32 个；包含所填域名及其各级子域名。不含协议、路径、端口或通配符。需与验证服务控制台域名设置一致。')">
                <label :for="`${fieldId}-hosts`" class="cursor-help">{{ tr('允许域名') }}</label>
              </HelpTooltip>
            </legend>
            <textarea v-if="editing" :id="`${fieldId}-hosts`" v-model="form.hostnames" class="textarea textarea-bordered min-h-24 w-full font-mono" placeholder="console.example.com&#10;login.example.com" />
            <div v-else :id="`${fieldId}-hosts`" class="flex min-h-10 w-full items-center rounded-field bg-base-200 px-3 py-2 font-mono text-sm whitespace-pre-wrap break-all">{{ form.hostnames || '—' }}</div>
          </fieldset>

          <div class="min-w-0 border-t border-dashed border-base-300 pt-4 sm:col-span-2">
            <button type="button" class="flex w-full cursor-pointer items-center justify-between rounded-field py-1 text-sm font-medium transition-opacity hover:opacity-80" :aria-expanded="advancedOpen" :aria-controls="`${fieldId}-advanced`" @click="advancedOpen = !advancedOpen">
              <span>{{ tr('连接与流量限制') }}</span>
              <ChevronDown :size="16" class="opacity-70 transition-transform duration-200" :class="advancedOpen ? 'rotate-180' : ''" aria-hidden="true" />
            </button>
            <div :id="`${fieldId}-advanced`" class="grid transition-[grid-template-rows] duration-200 ease-out" :class="advancedOpen ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'" :inert="advancedOpen ? undefined : ''" :aria-hidden="advancedOpen ? 'false' : 'true'">
              <div class="min-h-0 overflow-hidden transition-opacity duration-200" :class="advancedOpen ? 'opacity-100' : 'opacity-0'">
                <div class="grid min-w-0 gap-4 pt-3 sm:grid-cols-3">
                  <fieldset class="fieldset min-w-0">
                    <legend class="fieldset-legend">
                      <label :for="`${fieldId}-timeout`">{{ tr('验证超时（毫秒）') }}</label>
                    </legend>
                    <input v-if="editing" :id="`${fieldId}-timeout`" v-model.number="form.timeout_ms" type="number" min="500" max="10000" step="1" class="input input-bordered w-full" />
                    <div v-else :id="`${fieldId}-timeout`" class="flex min-h-10 w-full items-center rounded-field bg-base-200 px-3 py-2 font-mono text-sm tabular-nums">{{ form.timeout_ms }}</div>
                  </fieldset>
                  <fieldset class="fieldset min-w-0">
                    <legend class="fieldset-legend">
                      <label :for="`${fieldId}-connect-timeout`">{{ tr('连接超时（毫秒）') }}</label>
                    </legend>
                    <input v-if="editing" :id="`${fieldId}-connect-timeout`" v-model.number="form.connect_timeout_ms" type="number" min="1" :max="form.timeout_ms" step="1" class="input input-bordered w-full" />
                    <div v-else :id="`${fieldId}-connect-timeout`" class="flex min-h-10 w-full items-center rounded-field bg-base-200 px-3 py-2 font-mono text-sm tabular-nums">{{ form.connect_timeout_ms }}</div>
                  </fieldset>
                  <fieldset class="fieldset min-w-0">
                    <legend class="fieldset-legend">
                      <label :for="`${fieldId}-concurrency`">{{ tr('单实例验证并发上限') }}</label>
                    </legend>
                    <input v-if="editing" :id="`${fieldId}-concurrency`" v-model.number="form.max_in_flight" type="number" min="1" max="256" step="1" class="input input-bordered w-full" />
                    <div v-else :id="`${fieldId}-concurrency`" class="flex min-h-10 w-full items-center rounded-field bg-base-200 px-3 py-2 font-mono text-sm tabular-nums">{{ form.max_in_flight }}</div>
                  </fieldset>
                  <fieldset class="fieldset min-w-0 sm:col-span-3">
                    <legend class="fieldset-legend">
                      <HelpTooltip :content="tr('默认关闭。开启时使用平台的可信代理规则解析客户端地址。')">
                        <span class="cursor-help">{{ tr('向验证服务发送访问者 IP') }}</span>
                      </HelpTooltip>
                    </legend>
                    <label v-if="editing" class="flex min-h-10 cursor-pointer items-center gap-2 text-sm">
                      <input v-model="form.send_remote_ip" type="checkbox" class="checkbox checkbox-sm" />
                      <span>{{ tr('向验证服务发送访问者 IP') }}</span>
                    </label>
                    <div v-else class="flex min-h-10 w-full items-center rounded-field bg-base-200 px-3 py-2 text-sm">{{ form.send_remote_ip ? tr('已启用') : tr('未启用') }}</div>
                  </fieldset>
                </div>
              </div>
            </div>
          </div>

          <fieldset class="fieldset min-w-0 sm:col-span-2">
            <legend class="fieldset-legend">
              <label :for="`${fieldId}-reason`">{{ tr('变更原因') }}</label>
              <span class="badge badge-ghost badge-sm">{{ tr('可选') }}</span>
            </legend>
            <input v-if="editing" :id="`${fieldId}-reason`" v-model="form.change_reason" class="input input-bordered w-full" maxlength="500" :placeholder="tr('例如：启用登录人机验证')" />
            <div v-else :id="`${fieldId}-reason`" class="flex min-h-10 w-full items-center rounded-field bg-base-200 px-3 py-2 text-sm break-all">{{ form.change_reason || '—' }}</div>
          </fieldset>
        </fieldset>
        </Transition>

        <div v-if="conflict" class="alert alert-warning text-sm" role="alert">{{ tr('配置已被其他管理员更新。重新加载会放弃当前未保存的修改。') }}</div>
        <p v-if="editing && dirty && problem" class="text-sm text-error" role="alert">{{ problem }}</p>
        <Transition name="edit-bar">
          <div v-if="editing" class="flex flex-wrap items-center justify-between gap-3 border-t border-base-300 pt-4">
            <p class="text-xs opacity-60">{{ dirty ? tr('有未保存的修改') : tr('所有修改已保存') }}</p>
            <button type="submit" class="btn btn-neutral btn-sm" :disabled="!dirty || !!problem || saving || conflict">
              <span v-if="saving" class="loading loading-spinner loading-sm" />
              {{ saving ? tr('保存中…') : tr('保存配置') }}
            </button>
          </div>
        </Transition>
      </form>
    </template>
  </div>
</template>
