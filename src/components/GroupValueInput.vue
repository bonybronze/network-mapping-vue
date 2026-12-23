<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import TagSearchInput from './TagSearchInput.vue'
import GroupOptionSummary from './GroupOptionSummary.vue'
import http from '../utils/http'
import { tr } from '../i18n/index.js'
import { asnBatch, asnValues, canonicalAsn } from '../utils/asnGroups'
import { groupData, groupError, groupKindLabel, GROUP_SEARCH_DEBOUNCE_MS, GROUP_OPTION_PREVIEW_LIMIT } from '../utils/configGroups'

const props = defineProps({
  modelValue: { type: [String, Array], required: true },
  kind: { type: String, required: true },
  users: { type: Array, default: () => [] },
  emailOnly: Boolean,
  family: String,
  disabled: Boolean,
  inputId: String,
  maximum: Number,
})
const emit = defineEmits(['update:modelValue', 'pending'])
const search = defineModel('draft', { type: String, default: '' })
const focused = ref(false), bulk = ref(false)
const groups = ref([]), offset = ref(0), more = ref(false), userLimit = ref(10)
const loading = ref(false), resolving = ref(false), error = ref('')
const asnOptions = ref([]), asnOffset = ref(0), asnMore = ref(false)
const asnLoading = ref(false), asnError = ref('')
const query = computed(() => search.value.trim())
const people = computed(() => props.kind === 'user')
const isAsn = computed(() => props.kind === 'asn')
const asnBatchValues = computed(() => isAsn.value ? asnBatch(query.value.replaceAll('，', ',')) : null)
const canSearchAsn = computed(() => isAsn.value && query.value.length <= 80 && (asnBatchValues.value?.length || 0) <= 1)
// A search term can also be an uncommitted address, domain, or port.
const pending = computed(() => resolving.value || (!people.value && !!query.value))
if (pending.value) emit('pending', 1)
watch(pending, active => emit('pending', active ? 1 : -1), { flush: 'sync' })
const placeholder = computed(() => people.value
  ? tr('搜索用户或用户组')
  : isAsn.value
    ? tr('搜索 ASN、AS 名称或 ASN 组')
    : tr('回车添加内容或搜索{0}', [groupKindLabel(props.kind)]))
function split(text) {
  if (props.kind === 'asn') return asnValues(text.replaceAll('，', ','))
  return text.split(/[,\n]+/).map(value => value.trim()).filter(Boolean)
}
const values = computed(() => [...new Set(people.value ? props.modelValue : split(props.modelValue))])
const eligible = computed(() => new Map(props.users.filter(user => !props.emailOnly || user.email).map(user => [user.id, props.emailOnly ? user.username + ' · ' + user.email : user.username])))
// Page the badges only. Updates always include the full selection.
const tagLimit = 100
const tagStart = ref(0)
watch(values, items => {
  if (tagStart.value >= items.length) tagStart.value = Math.floor(Math.max(0, items.length - 1) / tagLimit) * tagLimit
})
const tags = computed(() => values.value.slice(tagStart.value, tagStart.value + tagLimit).map(value => ({
  value,
  label: people.value ? eligible.value.get(value) || '#' + value
    : props.kind === 'asn' && canonicalAsn(value) ? `AS${value}` : value,
})))
const matches = computed(() => {
  const selected = new Set(values.value)
  const keyword = query.value.toLowerCase()
  return [...eligible.value].filter(([id, label]) => !selected.has(id) && label.toLowerCase().includes(keyword))
})
function update(next) {
  emit('update:modelValue', people.value ? next : next.join(props.kind === 'port' ? ',' : '\n'))
  error.value = ''
  search.value = ''
}
function add(entries) {
  if (props.disabled || !entries.length) return
  const next = [...new Set([...values.value, ...entries])]
  if (props.maximum && next.length > props.maximum) {
    error.value = tr('最多允许 {0} 项', [props.maximum])
    return
  }
  update(next)
}
function selectAsnOption(item) {
  const number = canonicalAsn(item.asn)
  if (!number) return
  add([number])
}
function enter() {
  if (resolving.value || !query.value) return
  if (isAsn.value) {
    if (asnBatchValues.value) {
      add(asnBatchValues.value)
      return
    }
    const first = asnOptions.value.find(item => !values.value.includes(String(item.asn)))
    if (first && !asnLoading.value && !asnError.value) {
      selectAsnOption(first)
      return
    }
    error.value = tr('请从搜索结果选择 ASN，或输入有效 ASN 号码后添加。')
    return
  }
  if (!people.value) add(split(query.value))
  else if (matches.value.length) add([matches.value[0][0]])
}
let timer, controller, asnController, resolution
function stop() {
  clearTimeout(timer)
  controller?.abort()
  asnController?.abort()
  loading.value = false
  asnLoading.value = false
}
async function load(start) {
  controller?.abort()
  const request = new AbortController()
  controller = request
  loading.value = true
  error.value = ''
  try {
    const data = groupData(await http.get('/api/config-groups', {
      params: { kind: props.kind, search: query.value, limit: 10, offset: start, preview_limit: GROUP_OPTION_PREVIEW_LIMIT },
      signal: request.signal,
    }))
    if (request.signal.aborted) return
    if (!Array.isArray(data.items) || data.items.some(group => group.kind !== props.kind)) throw new Error(tr('组服务响应无效'))
    groups.value = data.items
    more.value = data.has_more
    offset.value = start
  } catch (e) {
    if (!request.signal.aborted) error.value = groupError(e)
  } finally {
    if (!request.signal.aborted) loading.value = false
  }
}
async function loadAsnOptions(start) {
  asnController?.abort()
  if (!canSearchAsn.value) {
    asnOptions.value = []
    asnMore.value = false
    asnOffset.value = 0
    asnError.value = ''
    asnLoading.value = false
    return
  }
  const request = new AbortController()
  asnController = request
  asnLoading.value = true
  asnError.value = ''
  try {
    const data = groupData(await http.get('/api/config-groups/asn-options', {
      params: { search: query.value, limit: 10, offset: start },
      signal: request.signal,
    }))
    if (request.signal.aborted) return
    if (!Array.isArray(data.items) || data.items.some(item => !canonicalAsn(item.asn) || typeof item.name !== 'string')) throw new Error(tr('ASN 搜索服务响应无效'))
    asnOptions.value = data.items
    asnMore.value = Boolean(data.has_more)
    asnOffset.value = start
  } catch (e) {
    if (!request.signal.aborted) asnError.value = groupError(e)
  } finally {
    if (!request.signal.aborted) asnLoading.value = false
  }
}
watch([focused, query], ([active, term], [wasActive]) => {
  stop()
  groups.value = []
  more.value = false
  offset.value = 0
  asnOptions.value = []
  asnMore.value = false
  asnOffset.value = 0
  asnError.value = ''
  userLimit.value = 10
  if (!active) return
  error.value = ''
  if (term.length > 80) return
  if (!wasActive) {
    load(0)
    if (canSearchAsn.value) loadAsnOptions(0)
  } else {
    loading.value = true
    if (canSearchAsn.value) asnLoading.value = true
    timer = setTimeout(() => {
      load(0)
      if (canSearchAsn.value) loadAsnOptions(0)
    }, GROUP_SEARCH_DEBOUNCE_MS)
  }
})
async function choose(group) {
  if (resolving.value || props.disabled) return
  const request = new AbortController()
  resolution = request
  resolving.value = true
  error.value = ''
  try {
    const data = groupData(await http.post('/api/config-groups/resolve', { kind: props.kind, ids: [group.id] }, { signal: request.signal }))
    if (request.signal.aborted || props.disabled) return
    if (data.kind !== props.kind) throw new Error(tr('组服务响应无效'))
    if (people.value) {
      if (!['selected', 'all'].includes(data.user_mode) || !Array.isArray(data.user_ids)) throw new Error(tr('组服务响应无效'))
      const ids = data.user_mode === 'all' ? [...eligible.value.keys()] : data.user_ids.filter(id => eligible.value.has(id))
      if (!ids.length) throw new Error(tr('组内没有可用收件人'))
      add(ids)
    } else {
      const isAsn = props.kind === 'asn'
      if (!Array.isArray(data.values) || !data.values.every(value => isAsn
        ? typeof value === 'number' && canonicalAsn(value)
        : typeof value === 'string')) throw new Error(tr('组服务响应无效'))
      const entries = isAsn ? data.values.map(String) : data.values
      if (props.family && entries.some(value => value.includes(':') !== (props.family === 'ipv6'))) {
        throw new Error(tr('请选择仅包含 {0} 地址的组', [props.family.toUpperCase()]))
      }
      add(entries)
    }
  } catch (e) {
    if (!request.signal.aborted) error.value = groupError(e)
  } finally {
    if (!request.signal.aborted) resolving.value = false
  }
}
function cancelResolution() {
  resolution?.abort()
  resolving.value = false
}
watch(() => [props.modelValue, props.disabled, props.kind], cancelResolution)
onBeforeUnmount(() => {
  stop()
  resolution?.abort()
  if (pending.value) emit('pending', -1)
})
</script>

<template>
  <div class="min-w-0 w-full space-y-1">
    <textarea v-if="bulk" :id="inputId" :value="modelValue" class="textarea textarea-bordered min-h-28 w-full font-mono" :disabled="disabled" @input="emit('update:modelValue', $event.target.value)" />
    <TagSearchInput v-else v-model:search="search" :input-id="inputId" :items="tags" :placeholder="placeholder"
      :remove-label="tr('移除')" :disabled="disabled || resolving" :maxlength="people ? 80 : 32768"
      :batch-paste="!people" @focus="focused = true" @blur="focused = false" @enter="enter" @remove="update(values.filter(item => item !== $event))">
      <div class="max-h-64 space-y-1 overflow-y-auto">
        <button v-if="!people && query && (!isAsn || asnBatchValues)" type="button" class="btn btn-ghost btn-sm w-full justify-start" @click="enter">
          {{ isAsn && asnBatchValues ? tr('添加 {0} 个 ASN 号码', [asnBatchValues.length]) : tr('添加输入内容') }}
        </button>
        <template v-if="people">
          <button v-for="[id, label] in matches.slice(0, userLimit)" :key="id" type="button" class="block w-full truncate rounded p-2 text-left text-sm hover:bg-base-200" @click="add([id])">{{ label }}</button>
          <button v-if="matches.length > userLimit" type="button" class="btn btn-ghost btn-xs" @click="userLimit += 10">{{ tr('加载更多') }}</button>
        </template>
        <template v-if="isAsn && canSearchAsn">
          <p class="px-2 pt-1 text-xs opacity-60">{{ query ? tr('ASN 搜索结果') : tr('常用 ASN 推荐（点击添加）') }}</p>
          <span v-if="asnLoading" class="loading loading-spinner loading-sm"></span>
          <p v-else-if="asnError" role="alert" class="px-2 text-xs text-error">
            {{ asnError }}
            <button type="button" class="btn btn-ghost btn-xs" :disabled="disabled" @click="loadAsnOptions(0)">{{ tr('重试') }}</button>
          </p>
          <template v-else-if="asnOptions.length">
            <button
              v-for="item in asnOptions"
              :key="item.asn"
              type="button"
              class="flex w-full items-center gap-2 rounded p-2 text-left text-sm hover:bg-base-200 disabled:opacity-50"
              :disabled="disabled || values.includes(String(item.asn))"
              @click="selectAsnOption(item)"
            >
              <span class="shrink-0 font-mono text-sm">AS{{ item.asn }}</span>
              <span class="min-w-0 flex-1 truncate text-xs opacity-70" :title="item.name">{{ item.name || tr('暂无说明') }}</span>
              <span v-if="values.includes(String(item.asn))" aria-hidden="true">✓</span>
            </button>
          </template>
          <p v-else class="p-2 text-xs opacity-60">{{ query ? tr('没有匹配的 ASN，可直接输入已知的 ASN 号码添加。') : tr('暂无可用推荐，请输入 ASN 号码或 AS 名称搜索。') }}</p>
          <div v-if="asnOffset || asnMore" class="flex justify-end gap-2">
            <button type="button" class="btn btn-ghost btn-xs" :disabled="asnLoading || !asnOffset" @click="loadAsnOptions(Math.max(0, asnOffset - 10))">{{ tr('上一页') }}</button>
            <button type="button" class="btn btn-ghost btn-xs" :disabled="asnLoading || !asnMore" @click="loadAsnOptions(asnOffset + 10)">{{ tr('下一页') }}</button>
          </div>
        </template>
        <p class="px-2 pt-1 text-xs opacity-60">{{ groupKindLabel(kind) }} · {{ tr('添加当前成员，后续组变更不会同步') }}</p>
        <span v-if="loading" class="loading loading-spinner loading-sm"></span>
        <button v-for="group in groups" :key="group.id" type="button" class="block w-full rounded p-2 text-left text-sm hover:bg-base-200" @click="choose(group)">
          <span class="block truncate">{{ group.name }}</span>
          <GroupOptionSummary :group="group" />
        </button>
        <p v-if="!loading && !groups.length && !error" class="p-2 text-xs opacity-60">{{ tr('没有符合条件的组') }}</p>
      </div>
      <div v-if="offset || more" class="flex justify-end gap-2">
        <button type="button" class="btn btn-ghost btn-xs" :disabled="loading || !offset" @click="load(offset - 10)">{{ tr('上一页') }}</button>
        <button type="button" class="btn btn-ghost btn-xs" :disabled="loading || !more" @click="load(offset + 10)">{{ tr('下一页') }}</button>
      </div>
    </TagSearchInput>
    <div v-if="!bulk && values.length > tagLimit" class="flex flex-wrap items-center justify-between gap-2 text-xs">
      <span>{{ tr('已选 {0}', [values.length]) }} · {{ tagStart + 1 }}–{{ tagStart + tags.length }}</span>
      <div class="flex gap-2">
        <button type="button" class="btn btn-ghost btn-xs" :disabled="disabled || !tagStart" @click="tagStart -= tagLimit">{{ tr('上一页') }}</button>
        <button type="button" class="btn btn-ghost btn-xs" :disabled="disabled || tagStart + tagLimit >= values.length" @click="tagStart += tagLimit">{{ tr('下一页') }}</button>
      </div>
    </div>
    <p v-if="!focused && query && !people && !error" class="text-xs text-warning">{{ tr('尚未添加输入内容，请按回车添加或清空搜索。') }}</p>
    <span v-if="resolving" class="loading loading-spinner loading-xs"></span>
    <p v-if="error" role="alert" class="text-xs text-error">{{ error }}</p>
    <button v-if="!people" type="button" class="btn btn-ghost btn-xs" :disabled="disabled || resolving" @click="bulk = !bulk; search = ''; error = ''">{{ bulk ? tr('标签模式') : tr('批量编辑') }}</button>
  </div>
</template>
