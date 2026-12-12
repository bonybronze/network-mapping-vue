<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import TagSearchInput from './TagSearchInput.vue'
import GroupOptionSummary from './GroupOptionSummary.vue'
import { tr } from '../i18n/index.js'
import http from '../utils/http'
import { groupData, groupError, GROUP_SEARCH_DEBOUNCE_MS, GROUP_OPTION_PREVIEW_LIMIT } from '../utils/configGroups'
import { ipBatch, ipValues } from '../utils/ipEntries'

const props = defineProps({ modelValue: { type: String, default: '' }, groupIds: { type: Array, default: () => [] }, groups: { type: Array, default: () => [] }, disabled: Boolean, maximumEntries: { type: Number, default: 64 }, maximumGroups: { type: Number, default: 50 }, allowGroups: { type: Boolean, default: true } })
const emit = defineEmits(['update:modelValue', 'update:groupIds', 'pending'])
const values = computed(() => ipValues(props.modelValue))
const known = ref(new Map()), search = ref(''), items = ref([]), loading = ref(false), error = ref(''), entryError = ref('')
const offset = ref(0), hasMore = ref(false), resultQuery = ref(''), selectedSearch = ref({ query: '', ids: [] })
const focused = ref(false), loaded = ref(false)
const batch = computed(() => ipBatch(search.value))
const canSearch = computed(() => props.allowGroups && search.value.trim().length <= 80 && (batch.value?.length || 0) <= 1)
const selectedItems = computed(() => [
  ...values.value.map(value => ({ value: `ip:${value}`, label: value })),
  ...props.groupIds.map(id => ({ value: `group:${id}`, label: `${tr('IP 组')}：${known.value.get(id)?.name || id}`, unavailable: known.value.get(id)?.available === false })),
])
let timer, controller, sequence = 0, disposed = false
watch(() => props.groups, groups => { for (const group of groups) known.value.set(group.id, group) }, { immediate: true })
function addEntries(entries) {
  if (props.disabled) return false
  const normalized = ipBatch(entries.join('\n'))
  if (!normalized) { entryError.value = tr('请输入有效的 IPv4、IPv6 地址或 CIDR。'); return false }
  const next = [...new Set([...values.value, ...normalized])]
  if (next.length > props.maximumEntries) { entryError.value = tr('最多允许 {0} 条地址。', [props.maximumEntries]); return false }
  emit('update:modelValue', next.join('\n')); search.value = ''; entryError.value = ''; return true
}
function choose(group) {
  if (props.disabled || loading.value || resultQuery.value !== search.value.trim() || props.groupIds.includes(group.id) || props.groupIds.length >= props.maximumGroups) return false
  known.value.set(group.id, { ...group, available: true })
  emit('update:groupIds', [...props.groupIds, group.id])
  const ids = selectedSearch.value.query === search.value.trim() ? selectedSearch.value.ids : []
  selectedSearch.value = { query: search.value.trim(), ids: [...new Set([...ids, group.id])] }
  entryError.value = ''; return true
}
function remove(value) {
  if (props.disabled) return
  if (value.startsWith('ip:')) emit('update:modelValue', values.value.filter(ip => ip !== value.slice(3)).join('\n'))
  else { const id = value.slice(6); emit('update:groupIds', props.groupIds.filter(value => value !== id)); selectedSearch.value.ids = selectedSearch.value.ids.filter(value => value !== id) }
}
function commitPending() {
  if (!search.value.trim()) return true
  if (selectedSearch.value.query === search.value.trim() && selectedSearch.value.ids.some(id => props.groupIds.includes(id))) return true
  if (batch.value) return addEntries(batch.value)
  entryError.value = tr('请选择 IP 组，或输入有效的 IP / CIDR 后添加；保存前请清空未选择的搜索内容。'); return false
}
function enter() {
  if (batch.value) return addEntries(batch.value)
  const group = items.value.find(group => !props.groupIds.includes(group.id))
  if (group && !error.value && choose(group)) return true
  entryError.value = tr('请输入有效的 IPv4、IPv6 地址或 CIDR。'); return false
}
async function load(next = 0) {
  if (!focused.value) return
  loaded.value = false
  const version = ++sequence, query = search.value.trim()
  controller?.abort(); controller = new AbortController()
  items.value = []; error.value = ''; resultQuery.value = ''; hasMore.value = false; offset.value = next
  if (!canSearch.value) { loading.value = false; return }
  loading.value = true
  try {
    const data = groupData(await http.get('/api/config-groups', { params: { kind: 'ip', search: query, limit: 10, offset: next, preview_limit: GROUP_OPTION_PREVIEW_LIMIT }, signal: controller.signal }))
    if (disposed || version !== sequence) return
    if (!Array.isArray(data.items) || data.items.some(group => group.kind !== 'ip' || typeof group.id !== 'string' || typeof group.name !== 'string')) throw new Error(tr('组服务响应无效'))
    items.value = data.items; hasMore.value = Boolean(data.has_more); resultQuery.value = query; loaded.value = true
    for (const group of data.items) known.value.set(group.id, { ...group, available: true })
    const keep = new Set([...props.groupIds, ...data.items.map(group => group.id)])
    known.value = new Map([...known.value].filter(([id]) => keep.has(id)))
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
  emit('pending', Boolean(search.value.trim())); selectedSearch.value = { query: '', ids: [] }
  clearTimeout(timer); controller?.abort(); sequence++; items.value = []; error.value = ''; entryError.value = ''; resultQuery.value = ''; hasMore.value = false; loading.value = focused.value && canSearch.value
  if (focused.value) timer = setTimeout(() => load(0), GROUP_SEARCH_DEBOUNCE_MS)
})
function resetSearch() { search.value = ''; emit('pending', false) }
onBeforeUnmount(() => { disposed = true; controller?.abort(); clearTimeout(timer); sequence++ })
defineExpose({ commitPending, addEntries, resetSearch })
</script>

<template>
  <div class="min-w-0 space-y-2">
    <TagSearchInput v-model:search="search" :items="selectedItems" :placeholder="allowGroups ? tr('输入 IP / CIDR 或搜索 IP 组') : tr('输入 IP / CIDR')" :remove-label="tr('移除')" :disabled="disabled" :maxlength="32768" inline-options @remove="remove" @enter="enter" @focus="activate" @blur="suspend">
      <template #tag="{ item }"><span v-if="item.unavailable" class="text-error">{{ tr('引用失效') }}</span></template>
      <button v-if="batch" type="button" class="flex min-h-10 w-full items-center rounded px-2 text-left text-sm hover:bg-base-200" :disabled="disabled" @click="addEntries(batch)">{{ tr('添加 {0} 条 IP / CIDR', [batch.length]) }}</button>
      <template v-if="canSearch">
        <div class="h-48 overflow-y-auto">
          <p v-if="error" role="alert" class="p-2 text-sm text-error">{{ error }} <button type="button" class="btn btn-ghost btn-sm" :disabled="disabled" @click="load(0)">{{ tr('重试') }}</button></p>
          <div v-else-if="loading" class="grid h-full place-items-center" role="status" :aria-label="tr('加载中')"><span class="loading loading-spinner loading-sm"></span></div>
          <div v-else-if="items.length" class="space-y-1"><button v-for="group in items" :key="group.id" type="button" class="flex min-h-10 w-full items-center gap-3 rounded px-2 text-left hover:bg-base-200 disabled:opacity-50" :disabled="disabled || groupIds.includes(group.id) || groupIds.length >= maximumGroups" @click="choose(group)"><span class="min-w-0 flex-1"><span class="block truncate text-sm" :title="group.name">{{ group.name }}</span><GroupOptionSummary :group="group" /></span><span v-if="groupIds.includes(group.id)" aria-hidden="true">✓</span></button></div>
          <p v-else class="p-2 text-xs opacity-60">{{ tr('没有符合条件的 IP 组，仍可直接添加 IP 或 CIDR。') }}</p>
        </div>
        <div class="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs"><span>{{ tr('选择当前账号的 IP 组，组内容更新后自动生效。') }}</span><div class="flex gap-2"><button type="button" class="btn btn-ghost btn-sm" :disabled="disabled || loading || offset === 0" @click="load(Math.max(0, offset - 10))">{{ tr('上一页') }}</button><button type="button" class="btn btn-ghost btn-sm" :disabled="disabled || loading || !hasMore" @click="load(offset + 10)">{{ tr('下一页') }}</button></div></div>
      </template>
      <p v-else-if="!batch" class="p-2 text-xs opacity-60">{{ tr('支持 IPv4、IPv6 单地址和 CIDR，可用逗号、空白或换行批量添加。') }}</p>
    </TagSearchInput>
    <p v-if="entryError" role="alert" class="text-sm text-error">{{ entryError }}</p>
    <p class="text-xs opacity-60">{{ tr('直接地址 {0} / {1}，IP 组 {2} / {3}', [values.length, maximumEntries, groupIds.length, maximumGroups]) }}</p>
  </div>
</template>
