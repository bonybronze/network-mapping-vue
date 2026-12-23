<script setup>
import { computed, onBeforeUnmount, onMounted, ref, useId } from 'vue'
import { Check, CircleX, Copy, Plus, RotateCw, SquarePen, Trash2 } from '@lucide/vue'
import { tr } from '@/i18n'
import AppAlert from '@/components/AppAlert.vue'
import AutoTooltip from '@/components/AutoTooltip.vue'
import ConfirmDialog from '@/components/ConfirmDialog.vue'
import HelpTooltip from '@/components/HelpTooltip.vue'
import { useUnsavedChanges } from '@/composables/useUnsavedChanges'
import http from '@/utils/http'
import {
  PRESET_SCRIPT_URLS,
  previewScriptTag,
  settingsForm,
  settingsPayload,
  validateSettings,
} from '@/utils/webAnalyticsSettings.js'

const fieldId = useId()
const confirmDialog = ref(null)
const endpoint = '/api/config/web-analytics'
const form = ref(null)
const saved = ref('')
const savedProvider = ref('none')
const savedTrackLoginPage = ref(false)
const editing = ref(false)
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
const scriptPreview = computed(() => (form.value ? previewScriptTag(form.value) : ''))

function providerLabel(provider) {
  switch (provider) {
    case 'umami': return 'Umami'
    case 'rybbit': return 'Rybbit'
    case 'custom': return tr('自定义前端脚本')
    default: return tr('未启用')
  }
}

const savedProviderBadge = computed(() => {
  switch (savedProvider.value) {
    case 'umami': return tr('当前已启用 Umami')
    case 'rybbit': return tr('当前已启用 Rybbit')
    case 'custom': return tr('当前已启用自定义脚本')
    default: return tr('当前未启用')
  }
})

let disposed = false
let readController

function apply(data) {
  form.value = settingsForm(data)
  saved.value = JSON.stringify(form.value)
  savedProvider.value = form.value.provider
  savedTrackLoginPage.value = form.value.track_login_page
  editing.value = false
  conflict.value = false
}

function toggleEdit() {
  if (loading.value || saving.value || forbidden.value || failed.value) return
  if (editing.value) {
    if (saved.value) form.value = JSON.parse(saved.value)
    editing.value = false
    conflict.value = false
    return
  }
  editing.value = true
}

function applyPresetScriptUrl(kind) {
  if (!editing.value || !form.value || !PRESET_SCRIPT_URLS[kind]) return
  form.value[kind].script_url = PRESET_SCRIPT_URLS[kind]
}

function addCustomAttribute() {
  if (!editing.value || !form.value || form.value.custom.attributes.length >= 16) return
  form.value.custom.attributes.push({ name: 'data-', value: '' })
}

function removeCustomAttribute(index) {
  if (!editing.value || !form.value) return
  form.value.custom.attributes.splice(index, 1)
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
      get title() { return tr('网站分析配置已保存') },
      get description() { return tr('新的页面访问将使用当前设置并自动更新 CSP 策略。已打开的页面刷新后生效。') },
    }
    return true
  } catch (error) {
    if (disposed) return false
    conflict.value = error.response?.status === 409
    forbidden.value = error.response?.status === 403
    alert.value = {
      type: 'error',
      get title() { return tr('网站分析配置保存失败') },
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
  if (copyTimer) clearTimeout(copyTimer)
})
</script>

<template>
  <div class="page-shell space-y-5">
    <ConfirmDialog ref="confirmDialog" />
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h1 class="page-title">{{ tr('网站分析') }}</h1>
        <p class="mt-1 text-sm opacity-65">{{ tr('配置前端注入的网站分析脚本，内置 Umami 与 Rybbit 预设，也支持自定义外部统计脚本。保存后自动联动 CSP 策略。') }}</p>
      </div>
      <button type="button" class="btn btn-ghost btn-sm" :disabled="loading || saving" @click="load">
        <RotateCw :size="15" aria-hidden="true" />
        {{ tr('重新加载') }}
      </button>
    </div>

    <AppAlert v-if="alert" :type="alert.type" :title="alert.title" :description="alert.description" @close="alert = null" />
    <p v-if="loading" role="status"><span class="loading loading-spinner loading-sm" /> {{ tr('正在加载网站分析配置…') }}</p>
    <div v-else-if="forbidden" class="alert alert-error" role="alert">{{ tr('仅管理员可以查看和修改网站分析配置。') }}</div>
    <div v-else-if="failed" class="alert alert-error" role="alert">{{ tr('配置加载失败，请重新加载。加载成功前无法修改设置。') }}</div>

    <template v-else-if="form">
      <!-- Summary Status Card -->
      <div class="card gap-4 border border-base-300 bg-base-100 p-5">
        <dl class="grid flex-1 grid-cols-1 gap-4 sm:grid-cols-3 sm:divide-x sm:divide-base-300">
          <div class="sm:pr-5">
            <dt class="text-xs opacity-60">{{ tr('当前分析服务') }}</dt>
            <dd class="mt-1 font-semibold" :class="savedProvider !== 'none' ? 'text-2xl' : 'text-base opacity-70'">{{ providerLabel(savedProvider) }}</dd>
          </div>
          <div class="sm:px-5">
            <dt class="text-xs opacity-60">{{ tr('配置修订') }}</dt>
            <dd class="mt-1 text-2xl font-semibold tabular-nums">{{ form.revision }}</dd>
          </div>
          <div class="sm:pl-5">
            <dt class="text-xs opacity-60">{{ tr('登录页统计') }}</dt>
            <dd class="mt-1 text-base font-semibold" :class="savedTrackLoginPage ? 'text-success' : 'opacity-70'">{{ savedTrackLoginPage ? tr('已启用') : tr('未启用') }}</dd>
          </div>
        </dl>
      </div>

      <!-- Main Config Card -->
      <form class="card gap-4 border border-base-300 bg-base-100 p-5" @submit.prevent="save">
        <div class="flex flex-wrap items-center justify-between gap-3 border-b border-base-300 pb-4">
          <div class="flex flex-wrap items-center gap-2">
            <h2 class="text-lg font-semibold">{{ tr('前端脚本注入') }}</h2>
            <span class="badge badge-sm" :class="savedProvider === 'none' ? 'badge-ghost' : 'badge-soft badge-success'">{{ savedProviderBadge }}</span>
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
              <HelpTooltip :content="tr('关闭时不加载任何外部分析脚本；支持填写 https:// 地址或以 / 开头的同源反代路径。')">
                <label :for="`${fieldId}-provider`" class="cursor-help">{{ tr('分析服务') }}</label>
              </HelpTooltip>
            </legend>
            <select v-if="editing" :id="`${fieldId}-provider`" v-model="form.provider" class="select select-bordered w-full">
              <option value="none">{{ tr('关闭') }}</option>
              <option value="umami">Umami</option>
              <option value="rybbit">Rybbit</option>
              <option value="custom">{{ tr('自定义前端脚本') }}</option>
            </select>
            <div v-else :id="`${fieldId}-provider`" class="flex min-h-10 w-full items-center rounded-field bg-base-200 px-3 py-2 text-sm">{{ providerLabel(form.provider) }}</div>
          </fieldset>

          <fieldset class="fieldset min-w-0">
            <legend class="fieldset-legend">
              <HelpTooltip :content="tr('默认关闭。开启后登录页也会加载分析脚本，便于统计未登录访问。')">
                <span class="cursor-help">{{ tr('包含登录页（/login）') }}</span>
              </HelpTooltip>
            </legend>
            <label v-if="editing" class="flex min-h-10 cursor-pointer items-center gap-2 text-sm">
              <input v-model="form.track_login_page" type="checkbox" class="checkbox checkbox-sm" />
              <span>{{ tr('在登录页加载分析脚本') }}</span>
            </label>
            <div v-else class="flex min-h-10 w-full items-center rounded-field bg-base-200 px-3 py-2 text-sm">{{ form.track_login_page ? tr('已启用') : tr('未启用') }}</div>
          </fieldset>

          <!-- Umami Preset Fields -->
          <template v-if="form.provider === 'umami'">
            <div class="flex flex-wrap items-center justify-between gap-2 border-t border-dashed border-base-300 pt-4 sm:col-span-2">
              <h3 class="text-sm font-semibold">{{ tr('Umami 预设配置') }}</h3>
              <button v-if="editing" type="button" class="btn btn-ghost btn-xs" @click="applyPresetScriptUrl('umami')">
                {{ tr('填入 Umami Cloud 默认地址') }}
              </button>
            </div>

            <fieldset class="fieldset min-w-0">
              <legend class="fieldset-legend">
                <HelpTooltip :content="tr('填写自建 Umami 或 Umami Cloud 的 script.js 地址，或同源反代路径。')">
                  <label :for="`${fieldId}-umami-url`" class="cursor-help">{{ tr('脚本地址') }}</label>
                </HelpTooltip>
              </legend>
              <input v-if="editing" :id="`${fieldId}-umami-url`" v-model="form.umami.script_url" class="input input-bordered w-full" autocomplete="off" maxlength="2048" placeholder="https://umami.example.com/script.js" />
              <div v-else :id="`${fieldId}-umami-url`" class="flex min-h-10 w-full items-center gap-2 rounded-field bg-base-200 px-3 text-sm" :class="form.umami.script_url ? 'py-1.5 pr-1.5' : 'py-2'">
                <span class="min-w-0 flex-1 break-all font-mono" :class="form.umami.script_url ? 'select-all' : ''">{{ form.umami.script_url || '—' }}</span>
                <button v-if="form.umami.script_url" type="button" class="btn btn-ghost btn-xs btn-square shrink-0" :aria-label="tr(copiedKey === 'umami-url' ? '已复制' : '复制')" :title="tr(copiedKey === 'umami-url' ? '已复制' : '复制')" @click="copyValue(form.umami.script_url, 'umami-url')">
                  <Check v-if="copiedKey === 'umami-url'" :size="14" class="text-success" aria-hidden="true" />
                  <Copy v-else :size="14" aria-hidden="true" />
                </button>
              </div>
            </fieldset>

            <fieldset class="fieldset min-w-0">
              <legend class="fieldset-legend">
                <HelpTooltip :content="tr('对应 Umami 脚本的 data-website-id 属性。')">
                  <label :for="`${fieldId}-umami-id`" class="cursor-help">Website ID</label>
                </HelpTooltip>
              </legend>
              <input v-if="editing" :id="`${fieldId}-umami-id`" v-model="form.umami.website_id" class="input input-bordered w-full" autocomplete="off" maxlength="128" placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx" />
              <div v-else :id="`${fieldId}-umami-id`" class="flex min-h-10 w-full items-center gap-2 rounded-field bg-base-200 px-3 text-sm" :class="form.umami.website_id ? 'py-1.5 pr-1.5' : 'py-2'">
                <span class="min-w-0 flex-1 break-all font-mono" :class="form.umami.website_id ? 'select-all' : ''">{{ form.umami.website_id || '—' }}</span>
                <button v-if="form.umami.website_id" type="button" class="btn btn-ghost btn-xs btn-square shrink-0" :aria-label="tr(copiedKey === 'umami-id' ? '已复制' : '复制')" :title="tr(copiedKey === 'umami-id' ? '已复制' : '复制')" @click="copyValue(form.umami.website_id, 'umami-id')">
                  <Check v-if="copiedKey === 'umami-id'" :size="14" class="text-success" aria-hidden="true" />
                  <Copy v-else :size="14" aria-hidden="true" />
                </button>
              </div>
            </fieldset>

            <fieldset class="fieldset min-w-0">
              <legend class="fieldset-legend">
                <HelpTooltip :content="tr('仅在上报接口与脚本域名不同时填写（data-host-url），系统会自动加入 CSP connect-src。')">
                  <label :for="`${fieldId}-umami-host`" class="cursor-help">{{ tr('上报地址（选填）') }}</label>
                </HelpTooltip>
              </legend>
              <input v-if="editing" :id="`${fieldId}-umami-host`" v-model="form.umami.host_url" class="input input-bordered w-full" autocomplete="off" maxlength="2048" placeholder="https://collect.example.com" />
              <div v-else :id="`${fieldId}-umami-host`" class="flex min-h-10 w-full items-center rounded-field bg-base-200 px-3 py-2 font-mono text-sm break-all">{{ form.umami.host_url || '—' }}</div>
            </fieldset>

            <fieldset class="fieldset min-w-0">
              <legend class="fieldset-legend">
                <HelpTooltip :content="tr('多个域名用英文逗号分隔（data-domains），留空表示不限制。')">
                  <label :for="`${fieldId}-umami-domains`" class="cursor-help">{{ tr('限定统计域名（选填）') }}</label>
                </HelpTooltip>
              </legend>
              <input v-if="editing" :id="`${fieldId}-umami-domains`" v-model="form.umami.domains" class="input input-bordered w-full" autocomplete="off" maxlength="512" placeholder="console.example.com,app.example.com" />
              <div v-else :id="`${fieldId}-umami-domains`" class="flex min-h-10 w-full items-center rounded-field bg-base-200 px-3 py-2 font-mono text-sm break-all">{{ form.umami.domains || '—' }}</div>
            </fieldset>

            <fieldset class="fieldset min-w-0 sm:col-span-2">
              <legend class="fieldset-legend">{{ tr('采集选项') }}</legend>
              <div v-if="editing" class="flex flex-wrap gap-5 py-1">
                <label class="flex cursor-pointer items-center gap-2 text-sm">
                  <input v-model="form.umami.exclude_search" type="checkbox" class="checkbox checkbox-sm" />
                  {{ tr('忽略 URL 查询参数（推荐，避免泄露搜索条件）') }}
                </label>
                <label class="flex cursor-pointer items-center gap-2 text-sm">
                  <input v-model="form.umami.auto_track" type="checkbox" class="checkbox checkbox-sm" />
                  {{ tr('自动追踪路由与页面访问') }}
                </label>
                <label class="flex cursor-pointer items-center gap-2 text-sm">
                  <input v-model="form.umami.do_not_track" type="checkbox" class="checkbox checkbox-sm" />
                  {{ tr('遵循浏览器 Do Not Track') }}
                </label>
              </div>
              <div v-else class="flex min-h-10 w-full flex-wrap items-center gap-2 rounded-field bg-base-200 px-3 py-2 text-sm">
                <span class="badge badge-sm" :class="form.umami.exclude_search ? 'badge-soft badge-success' : 'badge-ghost'">{{ tr('忽略 URL 查询参数') }}: {{ form.umami.exclude_search ? tr('已启用') : tr('未启用') }}</span>
                <span class="badge badge-sm" :class="form.umami.auto_track ? 'badge-soft badge-success' : 'badge-ghost'">{{ tr('自动追踪路由与页面访问') }}: {{ form.umami.auto_track ? tr('已启用') : tr('未启用') }}</span>
                <span class="badge badge-sm" :class="form.umami.do_not_track ? 'badge-soft badge-success' : 'badge-ghost'">{{ tr('遵循浏览器 Do Not Track') }}: {{ form.umami.do_not_track ? tr('已启用') : tr('未启用') }}</span>
              </div>
            </fieldset>
          </template>

          <!-- Rybbit Preset Fields -->
          <template v-if="form.provider === 'rybbit'">
            <div class="flex flex-wrap items-center justify-between gap-2 border-t border-dashed border-base-300 pt-4 sm:col-span-2">
              <h3 class="text-sm font-semibold">{{ tr('Rybbit 预设配置') }}</h3>
              <button v-if="editing" type="button" class="btn btn-ghost btn-xs" @click="applyPresetScriptUrl('rybbit')">
                {{ tr('填入 Rybbit Cloud 默认地址') }}
              </button>
            </div>

            <fieldset class="fieldset min-w-0">
              <legend class="fieldset-legend">
                <HelpTooltip :content="tr('填写自建 Rybbit 或 Rybbit Cloud 的 /api/script.js 地址，或同源反代路径。')">
                  <label :for="`${fieldId}-rybbit-url`" class="cursor-help">{{ tr('脚本地址') }}</label>
                </HelpTooltip>
              </legend>
              <input v-if="editing" :id="`${fieldId}-rybbit-url`" v-model="form.rybbit.script_url" class="input input-bordered w-full" autocomplete="off" maxlength="2048" placeholder="https://analytics.example.com/api/script.js" />
              <div v-else :id="`${fieldId}-rybbit-url`" class="flex min-h-10 w-full items-center gap-2 rounded-field bg-base-200 px-3 text-sm" :class="form.rybbit.script_url ? 'py-1.5 pr-1.5' : 'py-2'">
                <span class="min-w-0 flex-1 break-all font-mono" :class="form.rybbit.script_url ? 'select-all' : ''">{{ form.rybbit.script_url || '—' }}</span>
                <button v-if="form.rybbit.script_url" type="button" class="btn btn-ghost btn-xs btn-square shrink-0" :aria-label="tr(copiedKey === 'rybbit-url' ? '已复制' : '复制')" :title="tr(copiedKey === 'rybbit-url' ? '已复制' : '复制')" @click="copyValue(form.rybbit.script_url, 'rybbit-url')">
                  <Check v-if="copiedKey === 'rybbit-url'" :size="14" class="text-success" aria-hidden="true" />
                  <Copy v-else :size="14" aria-hidden="true" />
                </button>
              </div>
            </fieldset>

            <fieldset class="fieldset min-w-0">
              <legend class="fieldset-legend">
                <HelpTooltip :content="tr('对应 Rybbit 脚本的 data-site-id 属性。')">
                  <label :for="`${fieldId}-rybbit-id`" class="cursor-help">Site ID</label>
                </HelpTooltip>
              </legend>
              <input v-if="editing" :id="`${fieldId}-rybbit-id`" v-model="form.rybbit.site_id" class="input input-bordered w-full" autocomplete="off" maxlength="128" placeholder="123" />
              <div v-else :id="`${fieldId}-rybbit-id`" class="flex min-h-10 w-full items-center gap-2 rounded-field bg-base-200 px-3 text-sm" :class="form.rybbit.site_id ? 'py-1.5 pr-1.5' : 'py-2'">
                <span class="min-w-0 flex-1 break-all font-mono" :class="form.rybbit.site_id ? 'select-all' : ''">{{ form.rybbit.site_id || '—' }}</span>
                <button v-if="form.rybbit.site_id" type="button" class="btn btn-ghost btn-xs btn-square shrink-0" :aria-label="tr(copiedKey === 'rybbit-id' ? '已复制' : '复制')" :title="tr(copiedKey === 'rybbit-id' ? '已复制' : '复制')" @click="copyValue(form.rybbit.site_id, 'rybbit-id')">
                  <Check v-if="copiedKey === 'rybbit-id'" :size="14" class="text-success" aria-hidden="true" />
                  <Copy v-else :size="14" aria-hidden="true" />
                </button>
              </div>
            </fieldset>

            <fieldset class="fieldset min-w-0 sm:col-span-2">
              <legend class="fieldset-legend">{{ tr('采集选项') }}</legend>
              <div v-if="editing" class="flex flex-wrap gap-5 py-1">
                <label class="flex cursor-pointer items-center gap-2 text-sm">
                  <input v-model="form.rybbit.track_spa" type="checkbox" class="checkbox checkbox-sm" />
                  {{ tr('自动追踪 SPA 路由切换') }}
                </label>
                <label class="flex cursor-pointer items-center gap-2 text-sm">
                  <input v-model="form.rybbit.session_replay" type="checkbox" class="checkbox checkbox-sm" />
                  {{ tr('启用会话回放（涉及敏感资产画面，建议关闭）') }}
                </label>
              </div>
              <div v-else class="flex min-h-10 w-full flex-wrap items-center gap-2 rounded-field bg-base-200 px-3 py-2 text-sm">
                <span class="badge badge-sm" :class="form.rybbit.track_spa ? 'badge-soft badge-success' : 'badge-ghost'">{{ tr('自动追踪 SPA 路由切换') }}: {{ form.rybbit.track_spa ? tr('已启用') : tr('未启用') }}</span>
                <span class="badge badge-sm" :class="form.rybbit.session_replay ? 'badge-soft badge-warning' : 'badge-ghost'">{{ tr('会话回放') }}: {{ form.rybbit.session_replay ? tr('已启用') : tr('未启用') }}</span>
              </div>
            </fieldset>
          </template>

          <!-- Custom Frontend Script Fields -->
          <template v-if="form.provider === 'custom'">
            <div class="border-t border-dashed border-base-300 pt-4 sm:col-span-2">
              <h3 class="text-sm font-semibold">{{ tr('自定义前端脚本配置') }}</h3>
            </div>

            <fieldset class="fieldset min-w-0">
              <legend class="fieldset-legend">
                <HelpTooltip :content="tr('支持任意外部前端统计脚本（如 Plausible、Fathom、Simple Analytics、自建分析等），仅允许 https:// 或同源 / 路径。')">
                  <label :for="`${fieldId}-custom-url`" class="cursor-help">{{ tr('脚本地址') }}</label>
                </HelpTooltip>
              </legend>
              <input v-if="editing" :id="`${fieldId}-custom-url`" v-model="form.custom.script_url" class="input input-bordered w-full" autocomplete="off" maxlength="2048" placeholder="https://plausible.io/js/script.js" />
              <div v-else :id="`${fieldId}-custom-url`" class="flex min-h-10 w-full items-center gap-2 rounded-field bg-base-200 px-3 text-sm" :class="form.custom.script_url ? 'py-1.5 pr-1.5' : 'py-2'">
                <span class="min-w-0 flex-1 break-all font-mono" :class="form.custom.script_url ? 'select-all' : ''">{{ form.custom.script_url || '—' }}</span>
                <button v-if="form.custom.script_url" type="button" class="btn btn-ghost btn-xs btn-square shrink-0" :aria-label="tr(copiedKey === 'custom-url' ? '已复制' : '复制')" :title="tr(copiedKey === 'custom-url' ? '已复制' : '复制')" @click="copyValue(form.custom.script_url, 'custom-url')">
                  <Check v-if="copiedKey === 'custom-url'" :size="14" class="text-success" aria-hidden="true" />
                  <Copy v-else :size="14" aria-hidden="true" />
                </button>
              </div>
            </fieldset>

            <fieldset class="fieldset min-w-0">
              <legend class="fieldset-legend">
                <label :for="`${fieldId}-custom-mode`">{{ tr('加载方式') }}</label>
              </legend>
              <select v-if="editing" :id="`${fieldId}-custom-mode`" v-model="form.custom.load_mode" class="select select-bordered w-full">
                <option value="defer">defer</option>
                <option value="async">async</option>
              </select>
              <div v-else :id="`${fieldId}-custom-mode`" class="flex min-h-10 w-full items-center rounded-field bg-base-200 px-3 py-2 font-mono text-sm">{{ form.custom.load_mode }}</div>
            </fieldset>

            <fieldset class="fieldset min-w-0 sm:col-span-2">
              <legend class="fieldset-legend w-full justify-between">
                <HelpTooltip :content="tr('仅允许小写 data-* 属性及 crossorigin、integrity、referrerpolicy、id，最多 16 项。')">
                  <span class="cursor-help">{{ tr('脚本属性（选填）') }}</span>
                </HelpTooltip>
                <button v-if="editing" type="button" class="btn btn-ghost btn-xs" :disabled="form.custom.attributes.length >= 16" @click="addCustomAttribute">
                  <Plus :size="14" aria-hidden="true" />
                  {{ tr('添加属性') }}
                </button>
              </legend>
              <template v-if="editing">
                <div v-if="!form.custom.attributes.length" class="flex min-h-10 w-full items-center rounded-field bg-base-200 px-3 py-2 text-sm opacity-60">{{ tr('未配置自定义属性') }}</div>
                <div v-for="(attr, index) in form.custom.attributes" :key="index" class="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_1fr_auto]">
                  <input v-model="attr.name" class="input input-bordered input-sm w-full font-mono" autocomplete="off" maxlength="64" placeholder="data-domain" />
                  <input v-model="attr.value" class="input input-bordered input-sm w-full font-mono" autocomplete="off" maxlength="512" placeholder="console.example.com" />
                  <button type="button" class="btn btn-ghost btn-sm text-error" :aria-label="tr('删除属性')" @click="removeCustomAttribute(index)">
                    <Trash2 :size="15" aria-hidden="true" />
                  </button>
                </div>
              </template>
              <div v-else class="flex min-h-10 min-w-0 w-full flex-wrap items-center gap-2 rounded-field bg-base-200 px-3 py-2 font-mono text-sm">
                <template v-if="form.custom.attributes.length">
                  <AutoTooltip
                    v-for="(attr, index) in form.custom.attributes"
                    :key="index"
                    :content="`${attr.name}=&quot;${attr.value}&quot;`"
                  >
                    <span tabindex="0" class="badge badge-ghost badge-sm max-w-full min-w-0 cursor-help font-mono">
                      <span class="block max-w-[16rem] truncate sm:max-w-[24rem]">{{ attr.name }}="{{ attr.value }}"</span>
                    </span>
                  </AutoTooltip>
                </template>
                <span v-else>—</span>
              </div>
            </fieldset>

            <fieldset class="fieldset min-w-0 sm:col-span-2">
              <legend class="fieldset-legend">
                <HelpTooltip :content="tr('每行一个标准 https://host[:port]，最多 8 项。仅当脚本向其他域名发送统计数据时需要填写，系统会自动放行 CSP connect-src。')">
                  <label :for="`${fieldId}-custom-origins`" class="cursor-help">{{ tr('额外上报域名（选填）') }}</label>
                </HelpTooltip>
              </legend>
              <textarea v-if="editing" :id="`${fieldId}-custom-origins`" v-model="form.custom.connect_origins_text" class="textarea textarea-bordered min-h-24 w-full font-mono" placeholder="https://ingest.example.com" />
              <div v-else :id="`${fieldId}-custom-origins`" class="flex min-h-10 w-full items-center rounded-field bg-base-200 px-3 py-2 font-mono text-sm whitespace-pre-wrap break-all">{{ form.custom.connect_origins_text || '—' }}</div>
            </fieldset>
          </template>

          <fieldset v-if="scriptPreview" class="fieldset min-w-0 sm:col-span-2">
            <legend class="fieldset-legend">{{ tr('注入脚本预览') }}</legend>
            <div class="flex min-h-10 w-full items-center gap-2 rounded-field bg-base-200 px-3 py-1.5 pr-1.5 text-sm">
              <code class="min-w-0 flex-1 break-all font-mono text-xs select-all">{{ scriptPreview }}</code>
              <button type="button" class="btn btn-ghost btn-xs btn-square shrink-0" :aria-label="tr(copiedKey === 'preview' ? '已复制' : '复制')" :title="tr(copiedKey === 'preview' ? '已复制' : '复制')" @click="copyValue(scriptPreview, 'preview')">
                <Check v-if="copiedKey === 'preview'" :size="14" class="text-success" aria-hidden="true" />
                <Copy v-else :size="14" aria-hidden="true" />
              </button>
            </div>
          </fieldset>

          <fieldset class="fieldset min-w-0 sm:col-span-2">
            <legend class="fieldset-legend">
              <label :for="`${fieldId}-reason`">{{ tr('变更原因') }}</label>
              <span class="badge badge-ghost badge-sm">{{ tr('可选') }}</span>
            </legend>
            <input v-if="editing" :id="`${fieldId}-reason`" v-model="form.change_reason" class="input input-bordered w-full" maxlength="500" :placeholder="tr('例如：接入自建 Umami 统计')" />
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
