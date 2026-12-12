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
  <div class="space-y-3 min-w-0">
    <div v-if="modelValue.length" class="flex max-h-40 flex-wrap gap-2 overflow-y-auto rounded-box bg-base-200 p-3" :aria-label="tr('已选用户')">
      <button v-for="userId in modelValue" :key="userId" type="button" class="btn btn-outline btn-sm max-w-full" :disabled="disabled" :title="`${known.get(userId)?.username || userId} · ${tr('移除')}`" @click="toggle({ id: userId }, false)">
        <span class="max-w-48 truncate">{{ known.get(userId)?.username || `#${userId}` }}</span>
        <span v-if="known.get(userId)?.deleted" class="shrink-0 text-error">{{ tr('已删除') }}</span><span aria-hidden="true">×</span>
      </button>
    </div>
    <label class="sr-only" :for="id">{{ tr('搜索平台用户') }}</label>
    <input :id="id" v-model="search" class="input w-full" type="search" maxlength="80" :placeholder="tr('搜索平台用户')" :disabled="disabled" />
    <p v-if="error" class="text-error text-sm" role="alert">{{ error }} <button type="button" class="btn btn-ghost btn-sm" @click="load(0)">{{ tr('重试') }}</button></p>
    <div v-else-if="loading" class="grid min-h-24 place-items-center" role="status" :aria-label="tr('加载中')"><span class="loading loading-spinner loading-sm"></span></div>
    <div v-else class="max-h-56 space-y-1 overflow-y-auto rounded-box border border-base-300 p-2">
      <p v-if="!items.length" class="p-3 text-sm opacity-60">{{ tr('没有符合条件的用户') }}</p>
      <label v-for="user in items" :key="user.id" class="flex min-h-10 items-center gap-3 rounded px-2 hover:bg-base-200">
        <input type="checkbox" class="checkbox checkbox-sm shrink-0" :checked="modelValue.includes(user.id)" :disabled="disabled || (!modelValue.includes(user.id) && modelValue.length >= 2000)" @change="toggle(user, $event.target.checked)" />
        <span class="min-w-0 flex-1 truncate text-sm" :title="user.username">{{ user.username }}</span>
        <span v-if="user.disabled || user.locked" class="badge badge-ghost badge-sm shrink-0 whitespace-nowrap">{{ user.disabled ? tr('已禁用') : tr('登录锁定') }}</span>
      </label>
    </div>
    <div class="flex flex-wrap items-center justify-between gap-2 text-xs">
      <span>{{ tr('已选 {0} 个用户', [modelValue.length]) }}</span>
      <div class="flex gap-2"><button type="button" class="btn btn-ghost btn-sm" :disabled="disabled || loading || offset === 0" @click="load(Math.max(0, offset - 20))">{{ tr('上一页') }}</button><button type="button" class="btn btn-ghost btn-sm" :disabled="disabled || loading || !hasMore" @click="load(offset + 20)">{{ tr('下一页') }}</button></div>
    </div>
  </div>
</template>
