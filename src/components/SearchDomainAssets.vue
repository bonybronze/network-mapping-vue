<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { tr } from '@/i18n'
import { formatDateTime } from '@/i18n/time.js'
import http from '@/utils/http'
import EmptyState from '@/components/EmptyState.vue'
import { assetSources, assetStatusBadges, assetStatuses, scopeError, sortOptions } from '@/utils/domainScope.js'
import { assetUrlForDomain, assetUrlForIp } from '@/utils/assetTarget.js'

// Global-search "domain assets" result view. The query uses the same grammar as
// the scope workbench (the `domain_asset.` field prefix is optional); the
// server restricts results to scopes the user may see.
const props = defineProps({
  query: { type: String, required: true },
  // Changes on every submitted search so repeating a query still refreshes.
  run: { type: Number, default: 0 },
})

const PAGE_SIZE = 50
const items = ref([])
const total = ref(0)
const loading = ref(false)
const error = ref('')
const cursors = ref([null])
const nextCursor = ref(null)
const sort = ref('first_seen')
const order = ref('desc')
const page = computed(() => cursors.value.length)
let version = 0
let controller = null

async function load(after = null) {
  controller?.abort()
  controller = new AbortController()
  const current = ++version
  loading.value = true
  error.value = ''
  try {
    const { data } = await http.get('/api/domain-assets/search', {
      signal: controller.signal,
      params: { q: props.query, sort: sort.value, order: order.value, size: PAGE_SIZE, after: after ? JSON.stringify(after) : undefined },
    })
    if (current !== version) return
    items.value = data.data.items
    total.value = data.data.total ?? 0
    nextCursor.value = data.data.next
  } catch (e) {
    if (current !== version || e?.code === 'ERR_CANCELED') return
    items.value = []
    total.value = 0
    nextCursor.value = null
    error.value = scopeError(e)
  } finally {
    if (current === version) loading.value = false
  }
}

function restart() {
  cursors.value = [null]
  load()
}

function nextPage() {
  if (!nextCursor.value) return
  cursors.value = [...cursors.value, nextCursor.value]
  load(nextCursor.value)
}

function previousPage() {
  if (cursors.value.length < 2) return
  cursors.value = cursors.value.slice(0, -1)
  load(cursors.value.at(-1))
}

function changeSort() {
  order.value = sort.value === 'domain' ? 'asc' : 'desc'
  restart()
}

watch(() => [props.query, props.run], restart, { immediate: true })
onBeforeUnmount(() => { version++; controller?.abort() })
</script>

<template>
  <section class="mt-10 rounded-xl border border-base-300 bg-base-100 p-4 shadow-sm">
    <div class="mb-4 flex flex-wrap items-center justify-between gap-2">
      <h2 class="text-lg font-semibold">{{ tr('域名资产搜索结果') }}</h2>
      <div class="flex min-w-0 flex-wrap items-center gap-3 text-sm">
        <span>{{ tr('共 {0} 个匹配', [Number(total).toLocaleString()]) }}</span>
        <div role="group" :aria-label="tr('排序')" class="flex max-w-full items-center gap-1">
          <span class="shrink-0 whitespace-nowrap">{{ tr('排序') }}</span>
          <select v-model="sort" class="select select-bordered select-sm w-auto min-w-0" :aria-label="tr('排序字段')" :disabled="loading" @change="changeSort">
            <option v-for="(label, key) in sortOptions" :key="key" :value="key">{{ label }}</option>
          </select>
          <select v-model="order" class="select select-bordered select-sm w-auto min-w-0" :aria-label="tr('排序方向')" :disabled="loading" @change="restart">
            <option value="desc">{{ tr('降序') }}</option>
            <option value="asc">{{ tr('升序') }}</option>
          </select>
        </div>
      </div>
    </div>
    <div v-if="error" class="alert alert-error alert-soft mb-3 text-sm" role="alert">{{ error }}</div>
    <div class="overflow-x-auto" :aria-busy="loading">
      <table class="table table-sm table-pin-rows">
        <thead>
          <tr>
            <th>{{ tr('域名') }}</th><th>{{ tr('发现范围') }}</th><th>{{ tr('状态') }}</th><th>{{ tr('来源') }}</th>
            <th class="text-right">{{ tr('置信度') }}</th><th>{{ tr('解析地址') }}</th><th>{{ tr('首次发现') }}</th><th>{{ tr('最近解析') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="asset in items" :key="`${asset.scope_id}:${asset.domain}`" class="hover">
            <td class="font-mono">
              <a :href="assetUrlForDomain(asset.domain)" target="_blank" rel="noopener noreferrer" class="link link-hover">{{ asset.domain }}</a>
              <span v-if="asset.depth" class="badge badge-ghost badge-xs ml-1">{{ tr('深度 {0}', [asset.depth]) }}</span>
            </td>
            <td><router-link class="link link-hover" :to="`/domain-discovery/scopes/${asset.scope_id}`">{{ asset.scope_name || asset.scope_id }}</router-link></td>
            <td><span class="badge badge-sm badge-soft" :class="assetStatusBadges[asset.status]">{{ assetStatuses[asset.status] || asset.status }}</span></td>
            <td><span v-for="source in asset.sources" :key="source" class="badge badge-outline badge-xs mr-1">{{ assetSources[source] || source }}</span></td>
            <td class="text-right tabular-nums">{{ asset.confidence }}</td>
            <td class="font-mono text-xs">
              <template v-for="(addr, addrIdx) in (asset.addresses || []).slice(0, 2)" :key="addr">
                <span v-if="addrIdx > 0">, </span>
                <a :href="assetUrlForIp(addr)" target="_blank" rel="noopener noreferrer" class="link link-hover">{{ addr }}</a>
              </template>
              <span v-if="(asset.addresses || []).length > 2" class="opacity-60"> +{{ asset.addresses.length - 2 }}</span>
              <span v-if="asset.in_authorized_network" class="badge badge-success badge-xs ml-1">{{ tr('授权') }}</span>
            </td>
            <td class="whitespace-nowrap text-xs">{{ formatDateTime(asset.first_seen_at) }}</td>
            <td class="whitespace-nowrap text-xs">{{ asset.last_resolved_at ? formatDateTime(asset.last_resolved_at) : '—' }}</td>
          </tr>
          <tr v-if="!items.length && !loading && !error">
            <td colspan="8"><EmptyState :title="tr('没有匹配的域名资产')" :message="tr('调整查询条件，或等待发现模块运行。')" /></td>
          </tr>
        </tbody>
      </table>
    </div>
    <div class="mt-4 flex items-center justify-between text-sm">
      <span>{{ tr('第 {0} 页', [page]) }}</span>
      <div class="join">
        <button type="button" class="btn btn-sm join-item" :disabled="loading || page <= 1" @click="previousPage">{{ tr('上一页') }}</button>
        <button type="button" class="btn btn-sm join-item" :disabled="loading || !nextCursor" @click="nextPage">{{ tr('下一页') }}</button>
      </div>
    </div>
  </section>
</template>
