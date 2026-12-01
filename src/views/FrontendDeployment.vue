<script setup>
import { computed, onMounted, ref } from 'vue'
import AppAlert from '@/components/AppAlert.vue'
import ConfirmDialog from '@/components/ConfirmDialog.vue'
import { useUnsavedChanges } from '@/composables/useUnsavedChanges'
import { tr } from '@/i18n/index.js'
import { apiBaseOrigin, parseApiOrigin } from '@/utils/frontendDeployment'
import http from '@/utils/http'

const endpoint = '/api/config/frontend-deployment'
const status = ref(null)
const form = ref(null)
const saved = ref('')
const loading = ref(false)
const saving = ref(false)
const conflict = ref(false)
const alert = ref(null)
const confirmDialog = ref(null)

const fields = {
  mode: '部署方式',
  api_origin: '后端 HTTPS 来源',
  web_origin: '前端 HTTPS 来源',
  allowed_origins: '额外允许的前端来源',
}
const dirty = computed(() => form.value !== null && JSON.stringify(form.value) !== saved.value)

function connection(document) {
  if (document.mode === 'bundled') return tr('一体部署')
  return document.api_origin ? tr('分离部署 · 浏览器直连') : tr('分离部署 · 前端服务器转发')
}

function apply(data) {
  status.value = data
  const document = data.document
  form.value = {
    topology: document.mode === 'bundled' ? 'bundled' : document.api_origin ? 'direct' : 'proxy',
    apiOrigin: document.api_origin,
    webOrigin: document.web_origin,
    allowedOrigins: document.allowed_origins.join('\n'),
    reason: '',
  }
  saved.value = JSON.stringify(form.value)
  conflict.value = false
}

async function load() {
  if (loading.value || saving.value) return
  if (dirty.value && !await confirmDialog.value.ask({
    message: tr('重新加载会放弃未保存的修改，是否继续？'),
    confirmText: tr('放弃修改'),
  })) return

  loading.value = true
  alert.value = null
  try {
    const response = await http.get(endpoint, { timeout: 10000 })
    apply(response.data)
  } catch (error) {
    alert.value = {
      type: 'error',
      title: error.response?.status === 403 ? tr('仅管理员可以管理前端部署。') : tr('配置读取失败'),
    }
  } finally {
    loading.value = false
  }
}

const draft = computed(() => {
  if (!form.value) return null
  const { topology, apiOrigin, webOrigin, allowedOrigins } = form.value
  return {
    mode: topology === 'bundled' ? 'bundled' : 'external',
    api_origin: topology === 'direct' ? apiOrigin.trim() : '',
    web_origin: topology === 'bundled' ? '' : webOrigin.trim(),
    allowed_origins: topology === 'direct' ? allowedOrigins.split('\n').map(value => value.trim()).filter(Boolean) : [],
  }
})

const validation = computed(() => {
  if (!draft.value) return ''
  const { api_origin, web_origin, allowed_origins } = draft.value
  if (form.value.topology === 'direct' && (!api_origin || !web_origin)) {
    return tr('浏览器直连需要填写前端和后端 HTTPS 来源。')
  }
  try {
    for (const origin of [api_origin, web_origin, ...allowed_origins]) parseApiOrigin(origin)
  } catch {
    return tr('来源只包含 HTTPS 协议、主机和可选端口。')
  }
  return ''
})

async function save() {
  if (saving.value || loading.value || conflict.value || !dirty.value || validation.value) return false
  saving.value = true
  alert.value = null
  try {
    const response = await http.put(endpoint, {
      revision: status.value.revision,
      document: draft.value,
      change_reason: form.value.reason,
    }, { timeout: 10000 })
    apply(response.data)
    alert.value = { type: 'success', title: tr('前端部署配置已保存') }
    return true
  } catch (error) {
    conflict.value = error.response?.status === 409
    alert.value = {
      type: 'error',
      title: tr('配置保存失败'),
      description: conflict.value
        ? tr('配置已被其他管理员更新。重新加载会放弃当前未保存的修改。')
        : error.response?.data?.message || tr('请检查网络连接后重试。'),
    }
    return false
  } finally {
    saving.value = false
  }
}

function downloadManifest() {
  const manifest = JSON.stringify(status.value.next_manifest, null, 2) + '\n'
  const url = URL.createObjectURL(new Blob([manifest], { type: 'application/json' }))
  const link = document.createElement('a')
  link.href = url
  link.download = 'runtime-config.json'
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

useUnsavedChanges(dirty, save, confirmDialog)
onMounted(load)
</script>

<template>
  <div class="page-shell space-y-5">
    <ConfirmDialog ref="confirmDialog" />
    <div class="flex flex-wrap items-start justify-between gap-3">
      <h1 class="page-title">{{ tr('前端部署') }}</h1>
      <button type="button" class="btn btn-outline btn-sm" :disabled="loading || saving" @click="load">{{ tr('重新加载') }}</button>
    </div>
    <AppAlert v-if="alert" :type="alert.type" :title="alert.title" :description="alert.description" @close="alert = null" />
    <p v-if="loading" role="status"><span class="loading loading-spinner loading-sm" /> {{ tr('正在加载…') }}</p>
    <template v-else-if="status">
      <div class="card gap-4 border border-base-300 bg-base-100 p-5">
        <dl class="grid gap-3 text-sm sm:grid-cols-2">
          <div><dt class="opacity-60">{{ tr('当前部署') }}</dt><dd>{{ connection(status.active) }}</dd></div>
          <div><dt class="opacity-60">{{ tr('下次启动') }}</dt><dd>{{ connection(status.next) }}</dd></div>
          <div><dt class="opacity-60">{{ tr('浏览器当前连接') }}</dt><dd class="break-all">{{ apiBaseOrigin() }}</dd></div>
          <div v-if="status.next.api_origin"><dt class="opacity-60">{{ tr('下次启动的后端来源') }}</dt><dd class="break-all">{{ status.next.api_origin }}</dd></div>
        </dl>
        <p v-if="status.restart_required" class="alert alert-warning text-sm" role="status">{{ tr('已保存的部署变更将在服务端重启后生效。重启前请准备好前端托管和访问地址。') }}</p>
        <div v-if="Object.keys(status.overrides).length" class="rounded-box border border-base-300 p-3 text-sm">
          <p>{{ tr('这些字段以启动配置为准。保存会更新数据库中的值。') }}</p>
          <dl class="mt-2 grid gap-2 sm:grid-cols-2">
            <div v-for="(value, key) in status.overrides" :key="key">
              <dt class="opacity-60">{{ tr(fields[key]) }} · {{ status.override_source === 'env' ? tr('环境变量') : 'TOML' }}</dt>
              <dd class="break-all">{{ typeof value === 'object' ? JSON.stringify(value) : value || '—' }}</dd>
            </div>
          </dl>
        </div>
        <div v-if="status.next.mode === 'external'">
          <button type="button" class="btn btn-outline btn-sm" @click="downloadManifest">{{ tr('下载 runtime-config.json') }}</button>
          <p class="mt-2 text-xs opacity-60">{{ tr('独立静态站点可将此文件部署到站点根目录。') }}</p>
        </div>
      </div>

      <form class="card space-y-4 border border-base-300 bg-base-100 p-5" @submit.prevent="save">
        <fieldset class="grid gap-4" :disabled="saving">
          <label class="block">
            <span class="mb-2 block text-sm">{{ tr('部署方式') }}</span>
            <select v-model="form.topology" class="select select-bordered w-full sm:max-w-md">
              <option value="bundled">{{ tr('一体部署') }}</option>
              <option value="proxy">{{ tr('分离部署 · 前端服务器转发') }}</option>
              <option value="direct">{{ tr('分离部署 · 浏览器直连') }}</option>
            </select>
          </label>
          <label v-if="form.topology !== 'bundled'" class="block">
            <span class="mb-2 block text-sm">{{ tr('前端 HTTPS 来源') }}</span>
            <input v-model.trim="form.webOrigin" class="input input-bordered w-full sm:max-w-md" placeholder="https://ui.example.com" maxlength="512" />
          </label>
          <template v-if="form.topology === 'direct'">
            <label class="block">
              <span class="mb-2 block text-sm">{{ tr('后端 HTTPS 来源') }}</span>
              <input v-model.trim="form.apiOrigin" class="input input-bordered w-full sm:max-w-md" placeholder="https://api.example.com" maxlength="512" />
            </label>
            <label class="block">
              <span class="mb-2 block text-sm">{{ tr('额外允许的前端来源') }}</span>
              <textarea v-model="form.allowedOrigins" class="textarea textarea-bordered w-full sm:max-w-md" rows="3" />
              <span class="mt-2 block text-xs opacity-60">{{ tr('每行一个 HTTPS 来源。前端和后端必须属于同一站点。') }}</span>
            </label>
          </template>
          <label class="block">
            <span class="mb-2 block text-sm">{{ tr('变更说明（选填）') }}</span>
            <input v-model.trim="form.reason" class="input input-bordered w-full sm:max-w-md" maxlength="500" />
          </label>
        </fieldset>
        <p v-if="dirty && validation" class="text-sm text-error" role="alert">{{ validation }}</p>
        <div class="flex flex-wrap items-center justify-between gap-3 border-t border-base-300 pt-4">
          <p class="text-xs opacity-60">{{ tr('修订 {0}', [status.revision]) }}</p>
          <button type="submit" class="btn btn-neutral" :disabled="!dirty || !!validation || saving || conflict">{{ saving ? tr('保存中…') : tr('保存设置') }}</button>
        </div>
      </form>
    </template>
  </div>
</template>
