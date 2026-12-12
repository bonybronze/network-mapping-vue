<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import TagSearchInput from './TagSearchInput.vue'
import { tr } from '../i18n/index.js'
import http from '../utils/http'
import { groupData, groupError, GROUP_SEARCH_DEBOUNCE_MS } from '../utils/configGroups'

const props = defineProps({ modelValue: { type: Array, default: () => [] }, users: { type: Array, default: () => [] }, disabled: Boolean })
const emit = defineEmits(['update:modelValue'])
const search = ref(''), items = ref([]), loading = ref(false), error = ref(''), offset = ref(0), hasMore = ref(false)
const known = ref(new Map()), focused = ref(false), loaded = ref(false), resultQuery = ref('')
const maximum = ref(null)
const full = computed(() => maximum.value > 0 && props.modelValue.length >= maximum.value)
const tagStart = ref(0)
const tagLimit = 100
watch(() => props.modelValue.length, length => {
  if (tagStart.value >= length) tagStart.value = Math.floor(Math.max(0, length - 1) / tagLimit) * tagLimit
})
const selectedItems = computed(() => props.modelValue.slice(tagStart.value, tagStart.value + tagLimit).map(id => ({ value: id, label: known.value.get(id)?.username || `#${id}`, deleted: known.value.get(id)?.deleted })))
function selectUser(user) {
  if (props.disabled || full.value || props.modelValue.includes(user.id)) return
  toggle(user, true)
}
function selectFirst() {
  const user = items.value.find(item => !props.modelValue.includes(item.id))
  if (user && !loading.value && !error.value) selectUser(user)
}
let sequence = 0, timer, controller, disposed = false
watch(() => props.users, users => { for (const user of users) known.value.set(user.id, user) }, { immediate: true })
async function load(next = 0) {
  if (!focused.value) return
  loaded.value = false
  controller?.abort(); controller = new AbortController()
  const version = ++sequence
  loading.value = true; error.value = ''; items.value = []
  try {
    const data = groupData(await http.get('/api/config-groups/user-options', { params: { search: search.value.trim(), limit: 20, offset: next }, signal: controller.signal }))
    if (disposed || version !== sequence) return
    items.value = data.items; offset.value = next; hasMore.value = data.has_more; resultQuery.value = search.value.trim(); loaded.value = true
    for (const user of data.items) known.value.set(user.id, user)
    // Keep only this page and the current selection; no unbounded roster cache.
    const keep = new Set([...props.modelValue, ...data.items.map(user => user.id)])
    known.value = new Map([...known.value].filter(([key]) => keep.has(key)))
  } catch (e) { if (!disposed && version === sequence && e.code !== 'ERR_CANCELED') error.value = groupError(e) }
  finally { if (!disposed && version === sequence) loading.value = false }
}
function toggle(user, checked) {
  if (props.disabled) return
  known.value.set(user.id, user)
  emit('update:modelValue', checked ? [...new Set([...props.modelValue, user.id])] : props.modelValue.filter(id => id !== user.id))
}
function activate() {
  focused.value = true
  // The server rechecks membership quotas on each save.
  if (maximum.value === null) http.get('/api/config/runtime/platform_capacity').then(response => {
    if (!disposed) maximum.value = response.data?.data?.document?.members_per_group ?? 0
  }).catch(() => { if (!disposed) maximum.value = null })
  if (!loaded.value || resultQuery.value !== search.value.trim()) load(offset.value)
}
function suspend() { focused.value = false; clearTimeout(timer); controller?.abort(); sequence++; loading.value = false }
watch(search, () => { clearTimeout(timer); controller?.abort(); sequence++; loaded.value = false; offset.value = 0; loading.value = focused.value; items.value = []; if (focused.value) timer = setTimeout(() => load(0), GROUP_SEARCH_DEBOUNCE_MS) })
onBeforeUnmount(() => { disposed = true; sequence++; controller?.abort(); clearTimeout(timer) })
</script>

<template>
  <TagSearchInput v-model:search="search" :items="selectedItems" :placeholder="tr('搜索平台用户')" :remove-label="tr('移除')" :disabled="disabled" @remove="userId => toggle({ id: userId }, false)" @enter="selectFirst" @focus="activate" @blur="suspend">
    <template #tag="{ item }"><span v-if="item.deleted" class="text-error">{{ tr('已删除') }}</span></template>
      <p v-if="error" class="h-48 overflow-y-auto text-error text-sm" role="alert">{{ error }} <button type="button" class="btn btn-ghost btn-sm" @click="load(0)">{{ tr('重试') }}</button></p>
      <div v-else-if="loading" class="grid h-48 place-items-center" role="status" :aria-label="tr('加载中')"><span class="loading loading-spinner loading-sm"></span></div>
      <div v-else class="h-48 space-y-1 overflow-y-auto">
        <p v-if="!items.length" class="p-3 text-sm opacity-60">{{ tr('没有符合条件的用户') }}</p>
        <button v-for="user in items" :key="user.id" type="button" class="flex min-h-10 w-full items-center gap-3 rounded px-2 text-left hover:bg-base-200 disabled:opacity-50" :disabled="disabled || full || modelValue.includes(user.id)" @click="selectUser(user)">
          <span class="min-w-0 flex-1 truncate text-sm" :title="user.username">{{ user.username }}</span>
          <span v-if="modelValue.includes(user.id)" aria-hidden="true">✓</span>
          <span v-if="user.disabled || user.locked" class="badge badge-ghost badge-sm shrink-0 whitespace-nowrap">{{ user.disabled ? tr('已禁用') : tr('登录锁定') }}</span>
        </button>
      </div>
      <div class="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span>{{ tr('已选 {0} 个用户', [modelValue.length]) }}<template v-if="maximum"> / {{ maximum }}</template></span>
        <div class="flex gap-2"><button type="button" class="btn btn-ghost btn-sm" :disabled="disabled || loading || offset === 0" @click="load(Math.max(0, offset - 20))">{{ tr('上一页') }}</button><button type="button" class="btn btn-ghost btn-sm" :disabled="disabled || loading || !hasMore" @click="load(offset + 20)">{{ tr('下一页') }}</button></div>
      </div>
  </TagSearchInput>
  <div v-if="modelValue.length > tagLimit" class="flex flex-wrap items-center justify-between gap-2 text-xs">
    <span>{{ tr('已选 {0} 个用户', [modelValue.length]) }} · {{ tagStart + 1 }}–{{ tagStart + selectedItems.length }}</span>
    <div class="flex gap-2">
      <button type="button" class="btn btn-ghost btn-xs" :disabled="disabled || !tagStart" @click="tagStart -= tagLimit">{{ tr('上一页') }}</button>
      <button type="button" class="btn btn-ghost btn-xs" :disabled="disabled || tagStart + tagLimit >= modelValue.length" @click="tagStart += tagLimit">{{ tr('下一页') }}</button>
    </div>
  </div>
</template>
