<script setup>
import { tr } from '@/i18n/index.js'
import { formatDateTime as formatSystemDateTime } from '@/i18n/time.js'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Check, Copy, ExternalLink, Search, X } from '@lucide/vue'
import AutoTooltip from '@/components/AutoTooltip.vue'
import CellText from '@/components/CellText.vue'
import DeviceInfoBadge from '@/components/DeviceInfoBadge.vue'
import http from '@/utils/http'

const props = defineProps({
  endpoint: { type: String, required: true },
  title: { type: String, default: '搜索历史' },
  description: { type: String, default: '查看账号近期执行的搜索语句和结果概览。' },
  emptyMessage: { type: String, default: '暂无搜索历史' },
  showAdminFields: { type: Boolean, default: false },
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

const hasActiveFilter = computed(() => Boolean(keyword.value.trim() || searchType.value))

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

function timingRows(record) {
  const details = record?.timingDetails
  const totalMs = details?.tookMs ?? record?.tookMs
  return [
    [totalMs, '总耗时 {0} ms'],
    [details?.esTookMs, 'ES 服务端 {0} ms'],
    [details?.esWallMs, 'ES 往返 {0} ms'],
    [details?.dnsTookMs, 'DNS耗时 {0} ms'],
    [details?.intelTookMs, '情报标注 {0} ms'],
  ]
    .filter(([value]) => value !== null && value !== undefined)
    .map(([value, label]) => tr(label, [value]))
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

function resetFilters() {
  if (!hasActiveFilter.value) return
  keyword.value = ''
  searchType.value = ''
  fetchRecords(1)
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
    <div class="flex flex-col gap-3 border-b border-base-300 pb-4 lg:flex-row lg:items-center lg:justify-between">
      <div class="min-w-0">
        <h2 class="text-lg font-semibold">{{ tr(title) }}</h2>
        <p class="mt-1 text-xs opacity-60">{{ tr(description) }}</p>
      </div>
      <form class="flex flex-wrap items-center gap-2 lg:justify-end" @submit.prevent="fetchRecords(1)">
        <select
          v-model="searchType"
          class="select select-bordered select-sm w-full sm:w-36"
          :aria-label="tr('全部类型')"
          :disabled="loading"
          @change="fetchRecords(1)"
        >
          <option value="">{{ tr('全部类型') }}</option>
          <option v-for="item in searchTypes" :key="item.value" :value="item.value">{{ tr(item.label) }}</option>
        </select>
        <div class="join w-full sm:w-auto">
          <label class="input input-bordered input-sm join-item flex w-full items-center gap-1.5 sm:w-56">
            <Search :size="14" class="shrink-0 opacity-50" aria-hidden="true" />
            <input
              v-model="keyword"
              type="text"
              class="min-w-0 grow"
              :placeholder="tr('筛选搜索语句')"
              :disabled="loading"
            />
            <button
              v-if="keyword"
              type="button"
              class="btn btn-ghost btn-xs btn-square -mr-1 size-5 min-h-0"
              :aria-label="tr('清空')"
              :disabled="loading"
              @click="keyword = ''; fetchRecords(1)"
            >
              <X :size="12" aria-hidden="true" />
            </button>
          </label>
          <button type="submit" class="btn btn-neutral btn-sm join-item shrink-0" :disabled="loading">{{ tr('查询') }}</button>
        </div>
        <button
          v-if="hasActiveFilter"
          type="button"
          class="btn btn-ghost btn-sm"
          :disabled="loading"
          @click="resetFilters"
        >{{ tr('重置') }}</button>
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
            <th v-if="showAdminFields">{{ tr('触发 IP') }}</th>
            <th v-if="showAdminFields">{{ tr('请求 ID') }}</th>
            <th>{{ tr('触发设备') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="record in records" :key="record.id">
            <td class="whitespace-nowrap tabular-nums">{{ formatTime(record.createdAt) }}</td>
            <td class="whitespace-nowrap"><span class="badge badge-ghost badge-sm">{{ searchTypeLabel(record.searchType) }}</span></td>
            <td class="max-w-md">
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
            <td class="whitespace-nowrap tabular-nums">
              <AutoTooltip
                v-if="record.tookMs !== null && record.tookMs !== undefined"
                :copyable="false"
                prefer="bottom"
              >
                <span class="cursor-help border-b border-dashed border-base-content/30">{{ record.tookMs }} ms</span>
                <template #content>
                  <div class="space-y-0.5 text-xs tabular-nums">
                    <div v-for="row in timingRows(record)" :key="row">{{ row }}</div>
                  </div>
                </template>
              </AutoTooltip>
              <span v-else class="opacity-60">--</span>
            </td>
            <td v-if="showAdminFields" class="max-w-40 font-mono text-xs">
              <CellText :text="record.sourceIp || '--'" />
            </td>
            <td v-if="showAdminFields" class="max-w-36 font-mono text-xs">
              <CellText :text="record.requestId || '--'" />
            </td>
            <td class="max-w-72">
              <DeviceInfoBadge :device="record.device" :user-agent="record.userAgent" />
            </td>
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
