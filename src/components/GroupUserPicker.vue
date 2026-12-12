<script setup>
import { onBeforeUnmount, ref, useId, watch } from 'vue'
import { tr } from '../i18n/index.js'
import http from '../utils/http'
import { groupData, groupError } from '../utils/configGroups'

const props = defineProps({ modelValue: { type: Array, default: () => [] }, users: { type: Array, default: () => [] }, disabled: Boolean })
const emit = defineEmits(['update:modelValue'])
const id = useId()
const search = ref(''), items = ref([]), loading = ref(false), error = ref(''), offset = ref(0), hasMore = ref(false)
const known = ref(new Map())
const open = ref(false)
function selectUser(user) {
  if (props.disabled || modelFull() || props.modelValue.includes(user.id)) return
  toggle(user, true)
  search.value = ''
}
function modelFull() { return props.modelValue.length >= 2000 }
function selectFirst() {
  const user = items.value.find(item => !props.modelValue.includes(item.id))
  if (user && !loading.value && !error.value) selectUser(user)
}
let sequence = 0, timer, disposed = false
watch(() => props.users, users => { for (const user of users) known.value.set(user.id, user) }, { immediate: true })
async function load(next = 0) {
  const version = ++sequence
  loading.value = true; error.value = ''; items.value = []
  try {
    const data = groupData(await http.get('/api/config-groups/user-options', { params: { search: search.value.trim(), limit: 20, offset: next } }))
    if (disposed || version !== sequence) return
    items.value = data.items; offset.value = next; hasMore.value = data.has_more
    for (const user of data.items) known.value.set(user.id, user)
    // Keep only this page and the current selection; no unbounded roster cache.
    const keep = new Set([...props.modelValue, ...data.items.map(user => user.id)])
    known.value = new Map([...known.value].filter(([key]) => keep.has(key)))
  } catch (e) { if (!disposed && version === sequence) error.value = groupError(e) }
  finally { if (!disposed && version === sequence) loading.value = false }
}
function toggle(user, checked) {
  if (props.disabled) return
  known.value.set(user.id, user)
  emit('update:modelValue', checked ? [...new Set([...props.modelValue, user.id])] : props.modelValue.filter(id => id !== user.id))
}
watch(search, () => { clearTimeout(timer); sequence++; loading.value = true; items.value = []; timer = setTimeout(() => load(0), 250) })
onBeforeUnmount(() => { disposed = true; sequence++; clearTimeout(timer) })
load()
</script>

<template>
  <div class="relative min-w-0 space-y-2" @focusout="event => { if (!event.currentTarget.contains(event.relatedTarget)) open = false }">
    <label class="sr-only" :for="id">{{ tr('搜索平台用户') }}</label>
    <div class="input flex h-auto max-h-40 min-h-12 w-full flex-wrap items-center gap-2 overflow-y-auto py-2" :class="{ 'opacity-60': disabled }" @click="$refs.searchInput?.focus()">
      <span v-for="userId in modelValue" :key="userId" class="badge badge-ghost h-auto max-w-full gap-1 py-1 pr-1">
        <span class="max-w-48 truncate">{{ known.get(userId)?.username || `#${userId}` }}</span>
        <span v-if="known.get(userId)?.deleted" class="text-error">{{ tr('已删除') }}</span>
        <button type="button" class="shrink-0 rounded-full px-1 hover:bg-base-300" :disabled="disabled" :aria-label="`${tr('移除')} ${known.get(userId)?.username || userId}`" @click.stop="toggle({ id: userId }, false)">×</button>
      </span>
      <input :id="id" ref="searchInput" v-model="search" class="min-w-32 flex-1 bg-transparent outline-none" type="search" maxlength="80" :placeholder="tr('搜索平台用户')" :disabled="disabled" :aria-expanded="open" :aria-controls="`${id}-options`" @focus="open = true" @keydown.enter.prevent="selectFirst" @keydown.esc.stop="open = false" />
    </div>
    <div v-if="open" :id="`${id}-options`" class="absolute z-10 mt-1 w-full rounded-box border border-base-300 bg-base-100 p-2 shadow-lg">
      <p v-if="error" class="text-error text-sm" role="alert">{{ error }} <button type="button" class="btn btn-ghost btn-sm" @click="load(0)">{{ tr('重试') }}</button></p>
      <div v-else-if="loading" class="grid min-h-24 place-items-center" role="status" :aria-label="tr('加载中')"><span class="loading loading-spinner loading-sm"></span></div>
      <div v-else class="max-h-48 space-y-1 overflow-y-auto">
        <p v-if="!items.length" class="p-3 text-sm opacity-60">{{ tr('没有符合条件的用户') }}</p>
        <button v-for="user in items" :key="user.id" type="button" class="flex min-h-10 w-full items-center gap-3 rounded px-2 text-left hover:bg-base-200 disabled:opacity-50" :disabled="disabled || modelValue.includes(user.id) || modelFull()" @click="selectUser(user)">
          <span class="min-w-0 flex-1 truncate text-sm" :title="user.username">{{ user.username }}</span>
          <span v-if="modelValue.includes(user.id)" aria-hidden="true">✓</span>
          <span v-if="user.disabled || user.locked" class="badge badge-ghost badge-sm shrink-0 whitespace-nowrap">{{ user.disabled ? tr('已禁用') : tr('登录锁定') }}</span>
        </button>
      </div>
      <div class="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span>{{ tr('已选 {0} 个用户', [modelValue.length]) }}</span>
        <div class="flex gap-2"><button type="button" class="btn btn-ghost btn-sm" :disabled="disabled || loading || offset === 0" @click="load(Math.max(0, offset - 20))">{{ tr('上一页') }}</button><button type="button" class="btn btn-ghost btn-sm" :disabled="disabled || loading || !hasMore" @click="load(offset + 20)">{{ tr('下一页') }}</button></div>
      </div>
    </div>
  </div>
</template>
