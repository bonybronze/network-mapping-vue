<script setup>
import { tr } from '@/i18n/index.js'
import { formatDateTime as formatSystemDateTime } from '@/i18n/time.js'
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Check, Copy, ExternalLink } from '@lucide/vue'
import http from '@/utils/http'

const props = defineProps({
  endpoint: { type: String, required: true },
  title: { type: String, default: '搜索历史' },
  description: { type: String, default: '查看账号近期执行的搜索语句和结果概览。' },
  emptyMessage: { type: String, default: '暂无搜索历史' },
})

const emit = defineEmits(['error'])

const records = ref([])
const loading = ref(false)
const failed = ref(false)
const searchType = ref('')
const keyword = ref('')
const pagination = ref({ page: 1, pageSize: 10, total: 0, totalPages: 1 })
const copiedId = ref(null)
let copyTimer = null

const searchTypes = [
  { value: 'advanced', label: '资产搜索' },
  { value: 'statistics', label: '搜索统计' },
  { value: 'domains', label: '域名资产' },
  { value: 'ip', label: 'IP 搜索' },
  { value: 'network', label: '网段搜索' },
  { value: 'port', label: '端口搜索' },
  { value: 'service', label: '服务搜索' },
  { value: 'banner', label: 'Banner 搜索' },
]

function formatTime(value) {
  if (value === null || value === undefined || value === '') return '--'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '--'
  return formatSystemDateTime(date)
}

function searchTypeLabel(value) {
  const matched = searchTypes.find((item) => item.value === value)
  return matched ? tr(matched.label) : (value || '--')
}

function searchUrl(record) {
  if (!record?.query || !['advanced', 'statistics'].includes(record.searchType)) return ''
  return `/search.html?q=${encodeURIComponent(record.query)}&generate=0`
}

async function copyQuery(record) {
  if (!record?.query) return
  let copied = false
  try {
    await navigator.clipboard.writeText(record.query)
    copied = true
  } catch {
    const textarea = window.document.createElement('textarea')
    textarea.value = record.query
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
    emit('error', tr('浏览器不允许复制，请手动选择文本。'), '')
    return
  }
  copiedId.value = record.id
  if (copyTimer) clearTimeout(copyTimer)
  copyTimer = setTimeout(() => {
    if (copiedId.value === record.id) copiedId.value = null
  }, 1600)
}

async function fetchRecords(page = 1) {
  if (!props.endpoint || loading.value) return
  loading.value = true
  try {
    const params = { page, pageSize: pagination.value.pageSize }
    if (searchType.value) params.searchType = searchType.value
    if (keyword.value.trim()) params.query = keyword.value.trim()
    const response = await http.get(props.endpoint, { params })
    records.value = response.data?.data || []
    pagination.value = response.data?.pagination || pagination.value
    failed.value = false
  } catch (error) {
    console.error('fetch search history failed', error)
    failed.value = true
    emit('error', tr('搜索历史加载失败'), error?.response?.data?.message || tr('请稍后重试。'))
  } finally {
    loading.value = false
  }
}

function reload() {
  fetchRecords(pagination.value.page)
}

watch(() => props.endpoint, () => {
  searchType.value = ''
  keyword.value = ''
  pagination.value = { page: 1, pageSize: 10, total: 0, totalPages: 1 }
  fetchRecords(1)
})

onMounted(() => {
  fetchRecords(1)
})

onBeforeUnmount(() => {
  if (copyTimer) clearTimeout(copyTimer)
})

defineExpose({ reload })
</script>

<template>
  <div class="card gap-4 border border-base-300 bg-base-100 p-5">
    <div class="flex flex-wrap items-start justify-between gap-4 border-b border-base-300 pb-4">
      <div>
        <h2 class="text-lg font-semibold">{{ tr(title) }}</h2>
        <p class="mt-1 text-xs opacity-60">{{ tr(description) }}</p>
      </div>
      <form class="flex flex-wrap items-center gap-2" @submit.prevent="fetchRecords(1)">
        <input
          v-model="keyword"
          type="text"
          class="input input-bordered input-sm w-48"
          :placeholder="tr('筛选搜索语句')"
          :disabled="loading"
        />
        <select v-model="searchType" class="select select-bordered select-sm" :disabled="loading" @change="fetchRecords(1)">
          <option value="">{{ tr('全部类型') }}</option>
          <option v-for="item in searchTypes" :key="item.value" :value="item.value">{{ tr(item.label) }}</option>
        </select>
        <button type="submit" class="btn btn-neutral btn-sm" :disabled="loading">{{ tr('查询') }}</button>
      </form>
    </div>

    <div v-if="loading" class="grid min-h-36 place-items-center">
      <span class="loading loading-spinner loading-md"></span>
    </div>
    <div v-else-if="failed" class="grid min-h-36 place-items-center rounded-field bg-base-200 text-sm opacity-60">
      {{ tr('搜索历史加载失败') }}
    </div>
    <div v-else-if="records.length === 0" class="grid min-h-36 place-items-center rounded-field bg-base-200 text-sm opacity-60">
      {{ tr(emptyMessage) }}
    </div>
    <div v-else class="overflow-x-auto">
      <table class="table">
        <thead>
          <tr>
            <th>{{ tr('时间') }}</th>
            <th>{{ tr('类型') }}</th>
            <th>{{ tr('搜索语句') }}</th>
            <th>{{ tr('结果数') }}</th>
            <th>{{ tr('耗时') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="record in records" :key="record.id">
            <td class="whitespace-nowrap tabular-nums">{{ formatTime(record.createdAt) }}</td>
            <td class="whitespace-nowrap"><span class="badge badge-ghost badge-sm">{{ searchTypeLabel(record.searchType) }}</span></td>
            <td class="max-w-xl">
              <div class="flex items-center gap-1.5">
                <code class="min-w-0 flex-1 break-all font-mono text-xs">{{ record.query }}</code>
                <button
                  type="button"
                  class="btn btn-ghost btn-xs btn-square shrink-0"
                  :aria-label="tr(copiedId === record.id ? '已复制' : '复制')"
                  :title="tr(copiedId === record.id ? '已复制' : '复制')"
                  @click="copyQuery(record)"
                >
                  <Check v-if="copiedId === record.id" :size="13" class="text-success" aria-hidden="true" />
                  <Copy v-else :size="13" aria-hidden="true" />
                </button>
                <a
                  v-if="searchUrl(record)"
                  :href="searchUrl(record)"
                  target="_blank"
                  rel="noopener noreferrer"
                  class="btn btn-ghost btn-xs btn-square shrink-0"
                  :aria-label="tr('重新搜索')"
                  :title="tr('重新搜索')"
                >
                  <ExternalLink :size="13" aria-hidden="true" />
                </a>
              </div>
            </td>
            <td class="whitespace-nowrap tabular-nums">{{ record.resultCount ?? '--' }}</td>
            <td class="whitespace-nowrap tabular-nums">{{ record.tookMs !== null && record.tookMs !== undefined ? `${record.tookMs} ms` : '--' }}</td>
          </tr>
        </tbody>
      </table>
    </div>
    <div v-if="records.length" class="flex items-center justify-between border-t border-base-300 pt-4 text-xs">
      <span class="opacity-60">{{ tr('共') }} {{ pagination.total }} {{ tr('条，第') }} {{ pagination.page }} / {{ pagination.totalPages }} {{ tr('页') }}</span>
      <div class="join">
        <button class="btn btn-sm join-item" :disabled="pagination.page <= 1 || loading" @click="fetchRecords(pagination.page - 1)">{{ tr('上一页') }}</button>
        <button class="btn btn-sm join-item" :disabled="pagination.page >= pagination.totalPages || loading" @click="fetchRecords(pagination.page + 1)">{{ tr('下一页') }}</button>
      </div>
    </div>
  </div>
</template>
