<script setup>
import { computed, onBeforeUnmount, ref, useId, watch } from 'vue'
import { tr } from '../i18n/index.js'
import http from '../utils/http'
import GroupOptionSummary from './GroupOptionSummary.vue'
import { groupData, groupError, MAX_GROUP_SELECTION, GROUP_SEARCH_DEBOUNCE_MS, GROUP_OPTION_PREVIEW_LIMIT } from '../utils/configGroups'

// IDs are the controlled value. Call resolveSelection() before using a selection;
// resolution validates every ID again and never substitutes an unavailable group.
const props = defineProps({ kind: { type: String, required: true }, modelValue: { type: Array, default: () => [] }, disabled: Boolean, multiple: { type: Boolean, default: true } })
const emit = defineEmits(['update:modelValue', 'resolved'])
const id = useId()
const search = ref(''), items = ref([]), selectedNames = ref(new Map()), offset = ref(0), hasMore = ref(false)
const searchInput = ref(null)
const focused = ref(false), loaded = ref(false)
const loading = ref(false), resolving = ref(false), error = ref(''), selectionError = ref(''), resolved = ref(null)
let disposed = false, loadSequence = 0, resolveSequence = 0, timer, controller
const selectedSet = computed(() => new Set(props.modelValue))
async function load(next = 0) {
  if (!focused.value) return
  loaded.value = false; controller?.abort(); controller = new AbortController()
  const version = ++loadSequence
  loading.value = true; error.value = ''; items.value = []
  try {
    const data = groupData(await http.get('/api/config-groups', { params: { kind: props.kind, search: search.value.trim(), limit: 10, offset: next, preview_limit: GROUP_OPTION_PREVIEW_LIMIT }, signal: controller.signal }))
    if (disposed || version !== loadSequence) return
    items.value = data.items; offset.value = next; hasMore.value = data.has_more; loaded.value = true
    for (const group of data.items) selectedNames.value.set(group.id, group.name)
    const keep = new Set([...props.modelValue, ...data.items.map(group => group.id)])
    selectedNames.value = new Map([...selectedNames.value].filter(([key]) => keep.has(key)))
  } catch (e) { if (!disposed && version === loadSequence && e.code !== 'ERR_CANCELED') error.value = groupError(e) }
  finally { if (!disposed && version === loadSequence) loading.value = false }
}
function choose(group, checked) {
  if (props.disabled) return
  selectedNames.value.set(group.id, group.name)
  if (!checked) emit('update:modelValue', props.modelValue.filter(id => id !== group.id))
  else if (!props.multiple) emit('update:modelValue', [group.id])
  else if (props.modelValue.length < MAX_GROUP_SELECTION) emit('update:modelValue', [...new Set([...props.modelValue, group.id])])
}
async function resolveSelection() {
  const version = ++resolveSequence
  resolved.value = null; selectionError.value = ''
  if (!props.modelValue.length) { emit('resolved', null); return null }
  resolving.value = true
  try {
    const data = groupData(await http.post('/api/config-groups/resolve', { kind: props.kind, ids: [...props.modelValue] }))
    if (disposed || version !== resolveSequence) return null
    for (const group of data.groups) selectedNames.value.set(group.id, group.name)
    resolved.value = data; emit('resolved', data)
    return data
  } catch (e) {
    if (!disposed && version === resolveSequence) { selectionError.value = groupError(e); emit('resolved', null) }
    return null
  } finally { if (!disposed && version === resolveSequence) resolving.value = false }
}
watch(() => [props.kind, ...props.modelValue], () => { resolveSequence++; resolved.value = null; selectionError.value = ''; resolving.value = false; emit('resolved', null) })
function activate(event) {
  if (!focused.value && !loaded.value && event.target !== searchInput.value) return
  focused.value = true
  if (!loaded.value && !loading.value) { clearTimeout(timer); load(offset.value) }
}
function suspend() { focused.value = false; clearTimeout(timer); controller?.abort(); loadSequence++; loading.value = false }
function onFocusOut(event) {
  if (!event.relatedTarget && event.target !== searchInput.value && loading.value) { searchInput.value?.focus(); return }
  if (!event.currentTarget.contains(event.relatedTarget)) suspend()
}
function reload(next = 0) { loaded.value = false; offset.value = next; if (focused.value) return load(next) }
watch(() => props.kind, () => { clearTimeout(timer); controller?.abort(); loadSequence++; loaded.value = false; loading.value = false; offset.value = 0; items.value = []; search.value = ''; selectedNames.value.clear(); if (focused.value) timer = setTimeout(() => load(0), GROUP_SEARCH_DEBOUNCE_MS) }, { immediate: true })
watch(search, () => { clearTimeout(timer); controller?.abort(); loadSequence++; loaded.value = false; offset.value = 0; items.value = []; loading.value = focused.value; if (focused.value) timer = setTimeout(() => load(0), GROUP_SEARCH_DEBOUNCE_MS) })
onBeforeUnmount(() => { disposed = true; loadSequence++; resolveSequence++; controller?.abort(); clearTimeout(timer) })
defineExpose({ resolveSelection, reload })
</script>

<template>
  <div class="min-w-0 space-y-3" @focusin="activate" @focusout="onFocusOut">
    <div v-if="modelValue.length" class="flex max-h-40 flex-wrap gap-2 overflow-y-auto" :aria-label="tr('已选组')">
      <button v-for="groupId in modelValue" :key="groupId" type="button" class="btn btn-outline btn-sm max-w-full" :disabled="disabled" :title="selectedNames.get(groupId) || groupId" @click="choose({ id: groupId, name: selectedNames.get(groupId) || groupId }, false)">
        <span class="max-w-56 truncate">{{ selectedNames.get(groupId) || groupId }}</span><span aria-hidden="true">×</span>
      </button>
    </div>
    <label class="sr-only" :for="id">{{ tr('搜索组名称') }}</label><input :id="id" ref="searchInput" v-model="search" class="input w-full" type="search" maxlength="80" :placeholder="tr('搜索组名称')" :disabled="disabled" />
    <p v-if="error" class="h-64 overflow-y-auto text-sm text-error" role="alert">{{ error }} <button type="button" class="btn btn-ghost btn-sm" :disabled="disabled" @click="searchInput?.focus()">{{ tr('重试') }}</button></p>
    <div v-else-if="loading" class="grid h-64 place-items-center" role="status" :aria-label="tr('加载中')"><span class="loading loading-spinner loading-sm"></span></div>
    <p v-else-if="!loaded" class="p-3 text-sm opacity-60">{{ tr('聚焦搜索框后加载组。') }}</p>
    <div v-else class="h-64 overflow-y-auto rounded-box border border-base-300 p-2">
      <p v-if="!items.length" class="p-3 text-sm opacity-60">{{ tr('没有符合条件的组') }}</p>
      <label v-for="group in items" :key="group.id" class="flex min-h-12 items-center gap-3 rounded p-2 hover:bg-base-200">
        <input type="checkbox" class="checkbox checkbox-sm shrink-0" :checked="selectedSet.has(group.id)" :disabled="disabled || (multiple && !selectedSet.has(group.id) && modelValue.length >= MAX_GROUP_SELECTION)" @change="choose(group, $event.target.checked)" />
        <span class="min-w-0 flex-1"><span class="block truncate text-sm font-medium" :title="group.name">{{ group.name }}</span><GroupOptionSummary :group="group" /></span>
      </label>
    </div>
    <div class="flex flex-wrap items-center justify-between gap-2">
      <span class="text-xs opacity-60">{{ tr('已选 {0} 个组，最多 {1} 个', [modelValue.length, multiple ? MAX_GROUP_SELECTION : 1]) }}</span>
      <div class="flex gap-2"><button type="button" class="btn btn-ghost btn-sm" :disabled="disabled || loading || offset === 0" @click="load(Math.max(0, offset - 10))">{{ tr('上一页') }}</button><button type="button" class="btn btn-ghost btn-sm" :disabled="disabled || loading || !hasMore" @click="load(offset + 10)">{{ tr('下一页') }}</button></div>
    </div>
    <button type="button" class="btn btn-outline btn-sm" :disabled="disabled || resolving || !modelValue.length" @click="resolveSelection"><span v-if="resolving" class="loading loading-spinner loading-xs"></span>{{ tr('预览合并内容') }}</button>
    <p v-if="selectionError" role="alert" class="text-sm text-error">{{ selectionError }}</p>
    <div v-if="resolved" class="space-y-2 rounded-box bg-base-200 p-3 text-sm">
      <p v-if="resolved.user_mode === 'all'">{{ tr('所有用户（自动匹配）') }}</p>
      <template v-else><p>{{ tr('合并后共 {0} 条内容', [kind === 'user' ? resolved.user_ids.length : resolved.values.length]) }}</p><pre class="max-h-48 whitespace-pre-wrap break-all text-xs">{{ (kind === 'user' ? resolved.user_ids : resolved.values).slice(0, 100).join(kind === 'port' ? ',' : '\n') }}</pre><p v-if="(kind === 'user' ? resolved.user_ids : resolved.values).length > 100" class="text-xs opacity-60">{{ tr('仅预览前 100 条，实际选择包含全部内容。') }}</p></template>
    </div>
  </div>
</template>
