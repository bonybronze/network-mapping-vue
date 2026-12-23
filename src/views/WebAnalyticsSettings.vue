<script setup>
import { tr } from '../i18n/index.js'

import { computed, onBeforeUnmount, onMounted, ref, useId } from 'vue'
import AppAlert from '@/components/AppAlert.vue'
import ConfirmDialog from '@/components/ConfirmDialog.vue'
import http from '@/utils/http'
import {
  PRESET_SCRIPT_URLS,
  previewScriptTag,
  settingsForm,
  settingsPayload,
  validateSettings,
} from '@/utils/webAnalyticsSettings.js'
import { useUnsavedChanges } from '@/composables/useUnsavedChanges'
import { Plus, RotateCw, Trash2 } from '@lucide/vue'

const fieldId = useId()
const confirmDialog = ref(null)
const endpoint = '/api/config/web-analytics'
const form = ref(null)
const saved = ref('')
const savedProvider = ref('none')
const loading = ref(true)
const saving = ref(false)
const forbidden = ref(false)
const failed = ref(false)
const conflict = ref(false)
const alert = ref(null)

const dirty = computed(() => !!form.value && JSON.stringify(form.value) !== saved.value)
const problem = computed(() => (form.value ? validateSettings(form.value) : ''))
const scriptPreview = computed(() => (form.value ? previewScriptTag(form.value) : ''))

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
  conflict.value = false
}

function applyPresetScriptUrl(kind) {
  if (!form.value || !PRESET_SCRIPT_URLS[kind]) return
  form.value[kind].script_url = PRESET_SCRIPT_URLS[kind]
}

function addCustomAttribute() {
  if (!form.value || form.value.custom.attributes.length >= 16) return
  form.value.custom.attributes.push({ name: 'data-', value: '' })
}

function removeCustomAttribute(index) {
  if (!form.value) return
  form.value.custom.attributes.splice(index, 1)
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
  if (saving.value || loading.value || forbidden.value || failed.value || conflict.value || !dirty.value || problem.value) return false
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
onBeforeUnmount(() => { disposed = true; readController?.abort() })
</script>

<template>
  <div class="page-shell space-y-5">
    <ConfirmDialog ref="confirmDialog" />
    <div class="mb-4 flex flex-wrap items-start justify-between gap-3">
      <div>
        <h1 class="page-title">{{ tr('网站分析') }}</h1>
        <p class="mt-2 text-sm opacity-60">{{ tr('配置前端注入的网站分析脚本，内置 Umami 与 Rybbit 预设，也支持自定义外部统计脚本。保存后自动联动 CSP 策略。') }}</p>
      </div>
      <button type="button" class="btn btn-ghost btn-sm" :disabled="loading || saving" @click="load">
        <RotateCw :size="15" aria-hidden="true" />
        {{ tr('重新加载') }}
      </button>
    </div>

    <AppAlert v-if="alert" :type="alert.type" :title="alert.title" :description="alert.description" @close="alert = null" />
    <div v-if="loading" class="card border border-base-300 bg-base-100 p-6" role="status">
      <span class="loading loading-spinner loading-sm" />{{ tr('正在加载网站分析配置…') }}
    </div>
    <div v-else-if="forbidden" class="alert alert-error" role="alert">{{ tr('仅管理员可以查看和修改网站分析配置。') }}</div>
    <div v-else-if="failed" class="alert alert-error" role="alert">{{ tr('配置加载失败，请重新加载。加载成功前无法修改设置。') }}</div>

    <form v-else-if="form" class="card space-y-5 border border-base-300 bg-base-100 p-5" @submit.prevent="save">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h2 class="text-lg font-semibold">{{ tr('前端脚本注入') }}</h2>
        <span class="badge" :class="savedProvider === 'none' ? 'badge-ghost' : 'badge-success'">{{ savedProviderBadge }}</span>
      </div>

      <fieldset class="grid min-w-0 gap-5" :disabled="saving">
        <div class="grid min-w-0 gap-5 md:grid-cols-2">
          <div class="min-w-0">
            <label class="mb-2 block text-sm font-medium" :for="`${fieldId}-provider`">{{ tr('分析服务') }}</label>
            <select :id="`${fieldId}-provider`" v-model="form.provider" class="select select-bordered w-full">
              <option value="none">{{ tr('关闭') }}</option>
              <option value="umami">Umami</option>
              <option value="rybbit">Rybbit</option>
              <option value="custom">{{ tr('自定义前端脚本') }}</option>
            </select>
            <p class="mt-2 text-xs opacity-60">{{ tr('关闭时不加载任何外部分析脚本；支持填写 https:// 地址或以 / 开头的同源反代路径。') }}</p>
          </div>

          <div class="flex min-w-0 flex-col justify-center">
            <label class="flex items-center gap-2 text-sm font-medium">
              <input v-model="form.track_login_page" type="checkbox" class="checkbox checkbox-sm" />
              {{ tr('包含登录页（/login）') }}
            </label>
            <p class="mt-2 text-xs opacity-60">{{ tr('默认关闭。开启后登录页也会加载分析脚本，便于统计未登录访问。') }}</p>
          </div>
        </div>

        <!-- Umami Preset -->
        <div v-if="form.provider === 'umami'" class="space-y-4 rounded-box border border-base-300 p-4">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h3 class="text-sm font-semibold">{{ tr('Umami 预设配置') }}</h3>
            <button type="button" class="btn btn-ghost btn-xs" @click="applyPresetScriptUrl('umami')">
              {{ tr('填入 Umami Cloud 默认地址') }}
            </button>
          </div>
          <div class="grid min-w-0 gap-4 md:grid-cols-2">
            <div class="min-w-0">
              <label class="mb-2 block text-sm font-medium" :for="`${fieldId}-umami-url`">{{ tr('脚本地址') }}</label>
              <input :id="`${fieldId}-umami-url`" v-model="form.umami.script_url" class="input input-bordered w-full" autocomplete="off" maxlength="2048" placeholder="https://umami.example.com/script.js" />
              <p class="mt-2 text-xs opacity-60">{{ tr('填写自建 Umami 或 Umami Cloud 的 script.js 地址，或同源反代路径。') }}</p>
            </div>
            <div class="min-w-0">
              <label class="mb-2 block text-sm font-medium" :for="`${fieldId}-umami-id`">Website ID</label>
              <input :id="`${fieldId}-umami-id`" v-model="form.umami.website_id" class="input input-bordered w-full" autocomplete="off" maxlength="128" placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx" />
              <p class="mt-2 text-xs opacity-60">{{ tr('对应 Umami 脚本的 data-website-id 属性。') }}</p>
            </div>
            <div class="min-w-0">
              <label class="mb-2 block text-sm font-medium" :for="`${fieldId}-umami-host`">{{ tr('上报地址（选填）') }}</label>
              <input :id="`${fieldId}-umami-host`" v-model="form.umami.host_url" class="input input-bordered w-full" autocomplete="off" maxlength="2048" placeholder="https://collect.example.com" />
              <p class="mt-2 text-xs opacity-60">{{ tr('仅在上报接口与脚本域名不同时填写（data-host-url），系统会自动加入 CSP connect-src。') }}</p>
            </div>
            <div class="min-w-0">
              <label class="mb-2 block text-sm font-medium" :for="`${fieldId}-umami-domains`">{{ tr('限定统计域名（选填）') }}</label>
              <input :id="`${fieldId}-umami-domains`" v-model="form.umami.domains" class="input input-bordered w-full" autocomplete="off" maxlength="512" placeholder="console.example.com,app.example.com" />
              <p class="mt-2 text-xs opacity-60">{{ tr('多个域名用英文逗号分隔（data-domains），留空表示不限制。') }}</p>
            </div>
          </div>
          <div class="flex flex-wrap gap-5 pt-1">
            <label class="flex items-center gap-2 text-sm">
              <input v-model="form.umami.exclude_search" type="checkbox" class="checkbox checkbox-sm" />
              {{ tr('忽略 URL 查询参数（推荐，避免泄露搜索条件）') }}
            </label>
            <label class="flex items-center gap-2 text-sm">
              <input v-model="form.umami.auto_track" type="checkbox" class="checkbox checkbox-sm" />
              {{ tr('自动追踪路由与页面访问') }}
            </label>
            <label class="flex items-center gap-2 text-sm">
              <input v-model="form.umami.do_not_track" type="checkbox" class="checkbox checkbox-sm" />
              {{ tr('遵循浏览器 Do Not Track') }}
            </label>
          </div>
        </div>

        <!-- Rybbit Preset -->
        <div v-if="form.provider === 'rybbit'" class="space-y-4 rounded-box border border-base-300 p-4">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h3 class="text-sm font-semibold">{{ tr('Rybbit 预设配置') }}</h3>
            <button type="button" class="btn btn-ghost btn-xs" @click="applyPresetScriptUrl('rybbit')">
              {{ tr('填入 Rybbit Cloud 默认地址') }}
            </button>
          </div>
          <div class="grid min-w-0 gap-4 md:grid-cols-2">
            <div class="min-w-0">
              <label class="mb-2 block text-sm font-medium" :for="`${fieldId}-rybbit-url`">{{ tr('脚本地址') }}</label>
              <input :id="`${fieldId}-rybbit-url`" v-model="form.rybbit.script_url" class="input input-bordered w-full" autocomplete="off" maxlength="2048" placeholder="https://analytics.example.com/api/script.js" />
              <p class="mt-2 text-xs opacity-60">{{ tr('填写自建 Rybbit 或 Rybbit Cloud 的 /api/script.js 地址，或同源反代路径。') }}</p>
            </div>
            <div class="min-w-0">
              <label class="mb-2 block text-sm font-medium" :for="`${fieldId}-rybbit-id`">Site ID</label>
              <input :id="`${fieldId}-rybbit-id`" v-model="form.rybbit.site_id" class="input input-bordered w-full" autocomplete="off" maxlength="128" placeholder="123" />
              <p class="mt-2 text-xs opacity-60">{{ tr('对应 Rybbit 脚本的 data-site-id 属性。') }}</p>
            </div>
          </div>
          <div class="flex flex-wrap gap-5 pt-1">
            <label class="flex items-center gap-2 text-sm">
              <input v-model="form.rybbit.track_spa" type="checkbox" class="checkbox checkbox-sm" />
              {{ tr('自动追踪 SPA 路由切换') }}
            </label>
            <label class="flex items-center gap-2 text-sm">
              <input v-model="form.rybbit.session_replay" type="checkbox" class="checkbox checkbox-sm" />
              {{ tr('启用会话回放（涉及敏感资产画面，建议关闭）') }}
            </label>
          </div>
        </div>

        <!-- Custom Script Provider -->
        <div v-if="form.provider === 'custom'" class="space-y-4 rounded-box border border-base-300 p-4">
          <h3 class="text-sm font-semibold">{{ tr('自定义前端脚本配置') }}</h3>
          <div class="grid min-w-0 gap-4 md:grid-cols-3">
            <div class="min-w-0 md:col-span-2">
              <label class="mb-2 block text-sm font-medium" :for="`${fieldId}-custom-url`">{{ tr('脚本地址') }}</label>
              <input :id="`${fieldId}-custom-url`" v-model="form.custom.script_url" class="input input-bordered w-full" autocomplete="off" maxlength="2048" placeholder="https://plausible.io/js/script.js" />
              <p class="mt-2 text-xs opacity-60">{{ tr('支持任意外部前端统计脚本（如 Plausible、Fathom、Simple Analytics、自建分析等），仅允许 https:// 或同源 / 路径。') }}</p>
            </div>
            <div class="min-w-0">
              <label class="mb-2 block text-sm font-medium" :for="`${fieldId}-custom-mode`">{{ tr('加载方式') }}</label>
              <select :id="`${fieldId}-custom-mode`" v-model="form.custom.load_mode" class="select select-bordered w-full">
                <option value="defer">defer</option>
                <option value="async">async</option>
              </select>
            </div>
          </div>

          <div class="space-y-2">
            <div class="flex items-center justify-between gap-2">
              <span class="text-sm font-medium">{{ tr('脚本属性（选填）') }}</span>
              <button type="button" class="btn btn-ghost btn-xs" :disabled="form.custom.attributes.length >= 16" @click="addCustomAttribute">
                <Plus :size="14" aria-hidden="true" />
                {{ tr('添加属性') }}
              </button>
            </div>
            <p class="text-xs opacity-60">{{ tr('仅允许小写 data-* 属性及 crossorigin、integrity、referrerpolicy、id，最多 16 项。') }}</p>
            <div v-for="(attr, index) in form.custom.attributes" :key="index" class="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_1fr_auto]">
              <input v-model="attr.name" class="input input-bordered input-sm w-full" autocomplete="off" maxlength="64" placeholder="data-domain" />
              <input v-model="attr.value" class="input input-bordered input-sm w-full" autocomplete="off" maxlength="512" placeholder="console.example.com" />
              <button type="button" class="btn btn-ghost btn-sm text-error" :aria-label="tr('删除属性')" @click="removeCustomAttribute(index)">
                <Trash2 :size="15" aria-hidden="true" />
              </button>
            </div>
          </div>

          <div class="min-w-0">
            <label class="mb-2 block text-sm font-medium" :for="`${fieldId}-custom-origins`">{{ tr('额外上报域名（选填）') }}</label>
            <textarea :id="`${fieldId}-custom-origins`" v-model="form.custom.connect_origins_text" class="textarea textarea-bordered min-h-24 w-full" placeholder="https://ingest.example.com" />
            <p class="mt-2 text-xs opacity-60">{{ tr('每行一个标准 https://host[:port]，最多 8 项。仅当脚本向其他域名发送统计数据时需要填写，系统会自动放行 CSP connect-src。') }}</p>
          </div>
        </div>

        <div v-if="scriptPreview" class="rounded-box border border-base-300 bg-base-200/50 p-3">
          <div class="mb-1 text-xs font-medium opacity-70">{{ tr('注入脚本预览') }}</div>
          <code class="block break-all text-xs">{{ scriptPreview }}</code>
        </div>

        <div>
          <label class="mb-2 block text-sm font-medium" :for="`${fieldId}-reason`">{{ tr('变更说明（选填）') }}</label>
          <input :id="`${fieldId}-reason`" v-model="form.change_reason" class="input input-bordered w-full" maxlength="500" :placeholder="tr('例如：接入自建 Umami 统计')" />
        </div>
      </fieldset>

      <div v-if="conflict" class="alert alert-warning text-sm" role="alert">{{ tr('配置已被其他管理员更新。重新加载会放弃当前未保存的修改。') }}</div>
      <p v-if="dirty && problem" class="text-sm text-error" role="alert">{{ problem }}</p>
      <div class="flex flex-wrap items-center justify-between gap-3 border-t border-base-300 pt-4">
        <p class="text-xs opacity-60">{{ dirty ? tr('有未保存的修改') : tr('所有修改已保存') }}</p>
        <button type="submit" class="btn btn-neutral" :disabled="!dirty || !!problem || saving || conflict">
          <span v-if="saving" class="loading loading-spinner loading-sm" />
          {{ saving ? tr('保存中…') : tr('保存设置') }}
        </button>
      </div>
    </form>
  </div>
</template>
