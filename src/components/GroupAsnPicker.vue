<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import TagSearchInput from './TagSearchInput.vue'
import { tr } from '../i18n/index.js'
import http from '../utils/http'
import { groupData, groupError, GROUP_SEARCH_DEBOUNCE_MS } from '../utils/configGroups'
import { asnBatch, asnValues, canonicalAsn } from '../utils/asnGroups'
import { cdnDedicatedAsnsInList } from '../utils/cdn'

const props = defineProps({ modelValue: { type: String, default: '' }, disabled: Boolean })
const emit = defineEmits(['update:modelValue'])
const values = computed(() => asnValues(props.modelValue))
const cdnAsns = computed(() => cdnDedicatedAsnsInList(values.value))
const selectedItems = computed(() => values.value.map(value => ({ value, label: canonicalAsn(value) ? `AS${value}` : value })))
const search = ref(''), items = ref([]), loading = ref(false), error = ref(''), entryError = ref(''), resultQuery = ref('')
const offset = ref(0), hasMore = ref(false)
const selectedSearch = ref({ query: '', numbers: [] })
const focused = ref(false), loaded = ref(false)
const batch = computed(() => asnBatch(search.value))
const canSearch = computed(() => search.value.trim().length <= 80 && (batch.value?.length || 0) <= 1)
let sequence = 0, timer, controller, disposed = false

function add(numbers, clearSearch = true) {
  if (props.disabled) return false
  const next = [...new Set([...values.value, ...numbers])]
  if (next.length > 2000) { entryError.value = tr('每组最多 2000 条内容'); return false }
  emit('update:modelValue', next.join('\n'))
  if (clearSearch) search.value = ''
  entryError.value = ''
  return true
}
function selectAsn(item) {
  const number = canonicalAsn(item.asn)
  const query = search.value.trim()
  if (number && !loading.value && resultQuery.value === query && add([number], false)) {
    const numbers = selectedSearch.value.query === query ? selectedSearch.value.numbers : []
    selectedSearch.value = { query, numbers: [...new Set([...numbers, number])] }
    return true
  }
  return false
}
function remove(number) {
  if (props.disabled) return
  emit('update:modelValue', values.value.filter(value => value !== number).join('\n'))
  selectedSearch.value.numbers = selectedSearch.value.numbers.filter(value => value !== number)
}
function selectFirst() {
  if (batch.value) return add(batch.value)
  const first = items.value.find(item => !values.value.includes(String(item.asn)))
  if (first && !loading.value && !error.value && resultQuery.value === search.value.trim()) return selectAsn(first)
  entryError.value = tr('请从搜索结果选择 ASN，或输入有效 ASN 号码后添加。')
  return false
}
function commitPending() {
  if (!search.value.trim()) return true
  if (selectedSearch.value.query === search.value.trim() && selectedSearch.value.numbers.some(number => values.value.includes(number))) return true
  if (batch.value) return add(batch.value)
  entryError.value = tr('请先选择 ASN 搜索结果，或清空搜索内容后保存。')
  return false
}
async function load(next = 0) {
  if (!focused.value) return
  loaded.value = false
  const query = search.value.trim(), version = ++sequence
  controller?.abort()
  controller = new AbortController()
  items.value = []; resultQuery.value = ''; error.value = ''; hasMore.value = false; offset.value = next
  if (query.length > 80 || (asnBatch(query)?.length || 0) > 1) { loading.value = false; return }
  loading.value = true
  try {
    const data = groupData(await http.get('/api/config-groups/asn-options', { params: { search: query, limit: 20, offset: next }, signal: controller.signal }))
    if (disposed || version !== sequence) return
    if (!Array.isArray(data.items) || data.items.some(item => !canonicalAsn(item.asn) || typeof item.name !== 'string')) throw new Error(tr('ASN 搜索服务响应无效'))
    items.value = data.items; hasMore.value = Boolean(data.has_more); resultQuery.value = query; loaded.value = true
  } catch (e) { if (!disposed && version === sequence && e.code !== 'ERR_CANCELED') error.value = groupError(e) }
  finally { if (!disposed && version === sequence) loading.value = false }
}
function activate() {
  focused.value = true
  if (!loaded.value || resultQuery.value !== search.value.trim()) load(offset.value)
}
function suspend() {
  focused.value = false; clearTimeout(timer); controller?.abort(); sequence++; loading.value = false
}
watch(search, () => {
  loaded.value = false; offset.value = 0
  selectedSearch.value = { query: '', numbers: [] }
  clearTimeout(timer); controller?.abort(); sequence++; items.value = []; resultQuery.value = ''; error.value = ''; entryError.value = ''; hasMore.value = false
  loading.value = focused.value && Boolean(search.value.trim().length <= 80 && (batch.value?.length || 0) <= 1)
  if (focused.value) timer = setTimeout(() => load(0), GROUP_SEARCH_DEBOUNCE_MS)
})
onBeforeUnmount(() => { disposed = true; sequence++; controller?.abort(); clearTimeout(timer) })
defineExpose({ commitPending })
</script>

<template>
  <div class="min-w-0 space-y-2">
    <TagSearchInput batch-paste v-model:search="search" :items="selectedItems" :placeholder="tr('搜索 ASN 号码或 AS 名称')" :remove-label="tr('移除')" :disabled="disabled" :maxlength="32768" @remove="remove" @enter="selectFirst" @focus="activate" @blur="suspend">
      <p v-if="!search.trim()" class="p-2 text-xs font-medium">{{ tr('常用 ASN 推荐（点击添加）') }}</p>
      <button v-if="batch" type="button" class="flex min-h-10 w-full items-center rounded px-2 text-left text-sm hover:bg-base-200" :disabled="disabled" @click="add(batch)">{{ tr('添加 {0} 个 ASN 号码', [batch.length]) }}</button>
      <div v-if="canSearch" class="h-48 overflow-y-auto">
        <p v-if="error" role="alert" class="text-sm text-error">{{ error }} <button type="button" class="btn btn-ghost btn-sm" :disabled="disabled" @click="load(0)">{{ tr('重试') }}</button></p>
        <div v-else-if="loading" class="grid h-full place-items-center" role="status" :aria-label="tr('加载中')"><span class="loading loading-spinner loading-sm"></span></div>
        <div v-else-if="items.length" class="space-y-1">
          <button v-for="item in items" :key="item.asn" type="button" class="flex min-h-10 w-full items-center gap-3 rounded px-2 text-left hover:bg-base-200 disabled:opacity-50" :disabled="disabled || values.includes(String(item.asn)) || values.length >= 2000" @click="selectAsn(item)">
            <span class="shrink-0 font-mono text-sm">AS{{ item.asn }}</span><span class="min-w-0 flex-1 truncate text-xs opacity-70" :title="item.name">{{ item.name || tr('暂无说明') }}</span><span v-if="values.includes(String(item.asn))" aria-hidden="true">✓</span>
          </button>
        </div>
        <p v-else-if="!batch" class="p-2 text-xs opacity-60">{{ search.trim() ? tr('没有匹配的 ASN，可直接输入已知的 ASN 号码添加。') : tr('暂无可用推荐，请输入 ASN 号码或 AS 名称搜索。') }}</p>
      </div>
      <p v-else-if="!batch" class="p-2 text-xs opacity-60">{{ tr('搜索关键词最多 80 个字符；批量号码可按回车添加。') }}</p>
      <div v-if="canSearch" class="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs"><span>{{ tr('名称来自本地 ASN 数据库，添加时仅保存 ASN 号码。') }}</span><div class="flex gap-2"><button type="button" class="btn btn-ghost btn-sm" :disabled="disabled || loading || offset === 0" @click="load(Math.max(0, offset - 20))">{{ tr('上一页') }}</button><button type="button" class="btn btn-ghost btn-sm" :disabled="disabled || loading || !hasMore" @click="load(offset + 20)">{{ tr('下一页') }}</button></div></div>
    </TagSearchInput>
    <p v-if="entryError" role="alert" class="text-sm text-error">{{ entryError }}</p>
    <div v-if="cdnAsns.length" role="alert" class="alert alert-info alert-soft py-2 text-xs">
      <span>{{ tr('所选 ASN 包含 CDN 边缘网络（AS{0}），扫描结果可能不代表业务源站资产。', [cdnAsns.join(', AS')]) }}</span>
    </div>
    <p class="text-xs opacity-60">{{ tr('已选 {0} 个 ASN，最多 2000 个', [values.length]) }}</p>
  </div>
</template>
