<script setup>
import { computed, onBeforeUnmount, ref } from 'vue'
import { tr } from '../i18n/index.js'
import http from '@/utils/http'
import { discoveryReason } from '@/utils/domainDiscovery'

const props = defineProps({ certificate: { type: Object, required: true }, jobId: { type: String, default: '' } })
const pageSize = 100
const opened = ref(false), page = ref(0), result = ref(null), loading = ref(false), error = ref('')
const names = computed(() => props.jobId ? result.value?.names || [] : props.certificate.names?.slice(page.value * pageSize, (page.value + 1) * pageSize) || [])
const total = computed(() => props.jobId ? result.value?.total || 0 : props.certificate.names?.length || 0)
const pages = computed(() => Math.max(1, Math.ceil(total.value / (result.value?.page_size || pageSize))))
let request, requestedPage = 0

async function load(target) {
  if (!props.jobId) { page.value = target; return }
  request?.abort()
  const controller = new AbortController()
  request = controller
  requestedPage = target
  loading.value = true
  error.value = ''
  try {
    const response = await http.get(`/api/domain-discovery/jobs/${props.jobId}/results`, {
      signal: controller.signal, params: { page: target, certificate_id: props.certificate.crtsh_id },
    })
    if (controller.signal.aborted) return
    result.value = response.data.data
    page.value = result.value.page
  } catch (failure) {
    if (!controller.signal.aborted) error.value = discoveryReason(failure.response?.data?.code)
  } finally {
    if (request === controller) loading.value = false
  }
}

function toggle(event) {
  opened.value = event.currentTarget.open
  if (opened.value && props.jobId && !result.value && !loading.value) load(0)
}

onBeforeUnmount(() => request?.abort())
</script>

<template>
  <details class="rounded-lg border border-base-300 p-3" @toggle="toggle">
    <summary class="cursor-pointer text-sm">crt.sh #{{ certificate.crtsh_id }} · {{ certificate.full_san ? tr('完整 SAN') : tr('仅查询匹配名称') }} {{ tr('· 有效期') }} {{ certificate.not_before || tr('未知') }} {{ tr('至') }} {{ certificate.not_after || tr('未知') }}</summary>
    <div v-if="opened" class="mt-3 space-y-2 text-xs">
      <a class="link" :href="`https://crt.sh/?id=${certificate.crtsh_id}`" target="_blank" rel="noopener noreferrer">{{ tr('查看 crt.sh 原始记录') }}</a>
      <p v-if="certificate.fingerprint_sha256" class="break-all font-mono">SHA-256 {{ certificate.fingerprint_sha256 }}</p>
      <span v-if="loading" class="loading loading-spinner loading-xs" role="status" :aria-label="tr('正在加载...')"></span>
      <div v-else-if="error" class="alert alert-error"><span>{{ error }}</span><button class="btn btn-xs" @click="load(requestedPage)">{{ tr('重试') }}</button></div>
      <ul v-else class="max-h-64 overflow-y-auto font-mono"><li v-for="name in names" :key="name">{{ name }}</li></ul>
      <div v-if="pages > 1" class="flex items-center justify-between gap-2">
        <span>{{ page + 1 }} / {{ pages }}</span>
        <div class="join"><button class="btn btn-xs join-item" :disabled="loading || page === 0" @click="load(page - 1)">{{ tr('上一页') }}</button><button class="btn btn-xs join-item" :disabled="loading || page + 1 >= pages" @click="load(page + 1)">{{ tr('下一页') }}</button></div>
      </div>
    </div>
  </details>
</template>
