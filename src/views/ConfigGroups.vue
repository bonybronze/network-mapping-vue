<script setup>
import { computed, inject, nextTick, onBeforeUnmount, ref, useId, watch } from 'vue'
import { tr } from '../i18n/index.js'
import { formatDateTime } from '../i18n/time.js'
import AppAlert from '../components/AppAlert.vue'
import ConfirmDialog from '../components/ConfirmDialog.vue'
import EmptyState from '../components/EmptyState.vue'
import HelpTooltip from '../components/HelpTooltip.vue'
import GroupSelect from '../components/GroupSelect.vue'
import GroupUserPicker from '../components/GroupUserPicker.vue'
import GroupAsnPicker from '../components/GroupAsnPicker.vue'
import { useUnsavedChanges } from '../composables/useUnsavedChanges'
import { groupData, groupError, groupForm, groupKindLabel, groupKinds, groupPayload, groupSummary } from '../utils/configGroups'
import http from '../utils/http'

const fieldId = useId()
const access = inject('access', ref(null))
const isAdmin = computed(() => access.value?.role === 1)
const kinds = computed(() => isAdmin.value ? [...groupKinds, 'user'] : groupKinds)
const editorDialog = ref(null)
const asnPicker = ref(null)
const confirmDialog = ref(null), formRef = ref(null), selectorRef = ref(null), alerts = ref([])
const items = ref([]), loading = ref(true), failed = ref(false), busy = ref(false), offset = ref(0), hasMore = ref(false)
const search = ref(''), kind = ref(''), editor = ref(null), saved = ref(''), formError = ref('')
const previewKind = ref('ip'), selection = ref([])
const dirty = computed(() => Boolean(editor.value && JSON.stringify(editor.value) !== saved.value))
let disposed = false, loadSequence = 0
function notify(type, title, description = '') { alerts.value.unshift({ id: crypto.randomUUID(), type, title, description, timeout: type === 'error' ? 12000 : 7000 }) }
async function load(next = 0) {
  const version = ++loadSequence
  loading.value = true; failed.value = false
  try {
    const data = groupData(await http.get('/api/config-groups', { params: { ...(kind.value ? { kind: kind.value } : {}), search: search.value.trim(), limit: 20, offset: next } }))
    if (disposed || version !== loadSequence) return
    items.value = data.items; offset.value = next; hasMore.value = data.has_more
  } catch (error) { if (!disposed && version === loadSequence) { failed.value = true; items.value = []; notify('error', tr('组列表加载失败'), groupError(error)) } }
  finally { if (!disposed && version === loadSequence) loading.value = false }
}
async function save() {
  if (!editor.value || busy.value || !formRef.value?.reportValidity()) return false
  if (editor.value.kind === 'asn' && !asnPicker.value?.commitPending()) return false
  let payload
  try { payload = groupPayload(editor.value) } catch (error) { formError.value = groupError(error); return false }
  busy.value = true; formError.value = ''
  try {
    groupData(await (editor.value.id ? http.put(`/api/config-groups/${editor.value.id}`, payload) : http.post('/api/config-groups', payload)))
    editor.value = null; saved.value = ''
    notify('success', tr('组已保存'))
    selection.value = []; selectorRef.value?.reload(0)
    await load(0)
    return true
  } catch (error) { formError.value = groupError(error); return false }
  finally { busy.value = false }
}
async function closeEditor() {
  if (busy.value) return false
  if (dirty.value) {
    const choice = await confirmDialog.value.ask({ title: tr('未保存的修改'), message: tr('当前页面有未保存的修改。是否保存后离开？'), confirmText: tr('保存后离开'), discardText: tr('放弃修改并离开'), cancelText: tr('继续编辑') })
    if (choice === true) return save()
    if (choice !== 'discard') return false
  }
  editor.value = null; formError.value = ''; return true
}
async function edit(group = null) {
  if (busy.value || (editor.value && !await closeEditor())) return
  busy.value = true
  try {
    const data = group ? groupData(await http.get(`/api/config-groups/${group.id}`)) : null
    if (disposed) return
    editor.value = groupForm(data, kind.value || 'ip'); saved.value = JSON.stringify(editor.value); formError.value = ''
  } catch (error) { notify('error', tr('组加载失败'), groupError(error)) }
  finally { busy.value = false }
}
async function remove(group) {
  if (busy.value) return
  if (!await confirmDialog.value.ask({ message: tr('确定删除组“{0}”吗？', [group.name]), confirmText: tr('删除'), danger: true })) return
  busy.value = true
  try {
    groupData(await http.delete(`/api/config-groups/${group.id}`, { data: { expected_revision: group.revision } }))
    if (editor.value?.id === group.id) { editor.value = null; saved.value = '' }
    selection.value = []; selectorRef.value?.reload(0)
    notify('success', tr('组已删除')); await load(0)
  } catch (error) { notify('error', tr('组删除失败'), groupError(error)) }
  finally { busy.value = false }
}
useUnsavedChanges(dirty, save, confirmDialog)
watch(editor, async value => {
  await nextTick()
  if (value && !editorDialog.value?.open) editorDialog.value?.showModal()
  else if (!value && editorDialog.value?.open) editorDialog.value.close()
})
watch(previewKind, () => { selection.value = [] })
watch(isAdmin, admin => {
  if (!admin) {
    if (editor.value?.kind === 'user') editor.value = null
    if (kind.value === 'user') kind.value = ''
    if (previewKind.value === 'user') previewKind.value = 'ip'
  }
})
onBeforeUnmount(() => { disposed = true; loadSequence++ })
load()
</script>

<template>
  <div class="page-shell space-y-5">
    <header class="flex flex-wrap items-start justify-between gap-3"><div><h1 class="text-2xl font-bold">{{ tr('组配置') }}</h1><p class="mt-1 text-sm opacity-60">{{ tr('保存常用配置集合，组随当前账号保存，可在支持的位置重复选择。') }}</p></div><button class="btn btn-neutral" :disabled="busy" @click="edit()">{{ tr('新建组') }}</button></header>
    <dialog ref="editorDialog" class="modal" :aria-labelledby="`${fieldId}-title`" @cancel.prevent="closeEditor">
      <section v-if="editor" class="modal-box w-[calc(100vw-2rem)] max-w-3xl p-0">
      <form ref="formRef" class="card-body gap-4" @submit.prevent="save">
        <h2 :id="`${fieldId}-title`" class="card-title">{{ editor.id ? tr('编辑组') : tr('新建组') }}</h2>
        <div class="grid gap-4 md:grid-cols-2">
          <fieldset class="fieldset min-w-0"><label :for="`${fieldId}-name`" class="fieldset-legend">{{ tr('组名称') }}</label><input :id="`${fieldId}-name`" v-model="editor.name" class="input w-full" maxlength="80" required :disabled="busy" /></fieldset>
          <fieldset class="fieldset min-w-0"><label :for="`${fieldId}-kind`" class="fieldset-legend">{{ tr('组类型') }}</label><select :id="`${fieldId}-kind`" v-model="editor.kind" class="select w-full" :disabled="busy || Boolean(editor.id)"><option v-for="type in kinds" :key="type" :value="type">{{ groupKindLabel(type) }}</option></select><p v-if="editor.id" class="text-xs opacity-60">{{ tr('创建后不能修改组类型。') }}</p></fieldset>
        </div>
        <fieldset class="fieldset"><label :for="`${fieldId}-description`" class="fieldset-legend">{{ tr('说明') }}</label><textarea :id="`${fieldId}-description`" v-model="editor.description" class="textarea min-h-20 w-full" maxlength="500" :disabled="busy"></textarea></fieldset>
        <template v-if="editor.kind === 'user'">
          <fieldset class="fieldset"><legend class="fieldset-legend"><HelpTooltip :content="tr('所有用户在使用时自动匹配，不保存成员名单；指定用户按用户 ID 保存。')">{{ tr('成员模式') }}</HelpTooltip></legend><label class="flex cursor-pointer items-center gap-2"><input type="checkbox" class="checkbox" :checked="editor.user_mode === 'all'" :disabled="busy" @change="editor.user_mode = $event.target.checked ? 'all' : 'selected'" />{{ tr('所有用户') }}</label></fieldset>
          <p v-if="editor.user_mode === 'all'" class="rounded-box bg-base-200 p-4 text-sm">{{ tr('自动匹配所有未删除的平台用户，新用户无需加入组。系统账号除外；禁用和锁定状态由具体使用功能判断。') }}</p>
          <GroupUserPicker v-else v-model="editor.user_ids" :users="editor.users" :disabled="busy" />
          <p class="text-xs opacity-60">{{ tr('用户组是通用用户集合，不会授予成员任何权限。') }}</p>
        </template>
        <fieldset v-else-if="editor.kind === 'asn'" class="fieldset min-w-0"><legend class="fieldset-legend">{{ tr('组内容') }}</legend><GroupAsnPicker ref="asnPicker" v-model="editor.text" :disabled="busy" /><p class="text-xs opacity-60">{{ tr('可按 ASN 号码或 AS 名称搜索，选中后统一添加 ASN 号码；AS123 与 123 视为同一个。') }}</p></fieldset>
        <fieldset v-else class="fieldset"><label :for="`${fieldId}-values`" class="fieldset-legend">{{ tr('组内容') }}</label>
          <textarea :id="`${fieldId}-values`" v-model="editor.text" class="textarea min-h-36 w-full font-mono text-sm" required :disabled="busy" :placeholder="editor.kind === 'ip' ? '192.0.2.1\n192.0.2.0/24\n2001:db8::/48' : editor.kind === 'domain' ? 'example.com\nwww.example.com\nxn--fiqs8s.example' : editor.kind === 'country' ? 'CN, US, HK' : '1-11000,11211,20000,27017,34962-34964,65535'"></textarea>
          <p v-if="editor.kind === 'ip'" class="text-xs opacity-60">{{ tr('支持 IPv4、IPv6 单地址和 CIDR，使用逗号、空白或换行分隔。CIDR 保存为规范网段，不展开地址。') }}</p>
          <p v-else-if="editor.kind === 'domain'" class="text-xs opacity-60">{{ tr('支持域名及 Punycode，使用逗号、空白或换行分隔；统一小写、去掉末尾点并去重。请填写精确域名，不接受 URL、IP 或通配符。') }}</p>
          <p v-else-if="editor.kind === 'country'" class="text-xs opacity-60">{{ tr('填写国家及地区二字母代码，例如 CN；忽略大小写，保存为大写。') }}</p>
          <p v-else class="text-xs opacity-60">{{ tr('支持 1–65535 的单端口和区间，使用逗号分隔；自动合并重复及连续区间。') }}</p>
          <p class="text-xs opacity-60">{{ tr('每组最多 2000 条内容，保存时统一校验和规范化。') }}</p>
        </fieldset>
        <p v-if="formError" class="text-sm text-error" role="alert">{{ formError }}</p>
        <div class="flex flex-wrap justify-end gap-2"><button class="btn btn-ghost" type="button" :disabled="busy" @click="closeEditor">{{ tr('关闭编辑') }}</button><button class="btn btn-neutral" type="submit" :disabled="busy"><span v-if="busy" class="loading loading-spinner loading-xs"></span>{{ tr('保存') }}</button></div>
      </form>
      </section>
      <div class="modal-backdrop" @click="closeEditor"></div>
    </dialog>
    <section class="card border border-base-300 bg-base-100 shadow-sm"><div class="card-body gap-4">
      <form class="flex flex-wrap items-center gap-3" @submit.prevent="load(0)">
        <label class="sr-only" :for="`${fieldId}-search`">{{ tr('搜索组名称') }}</label><input :id="`${fieldId}-search`" v-model="search" class="input w-full sm:w-64" type="search" maxlength="80" :placeholder="tr('搜索组名称')" />
        <label class="sr-only" :for="`${fieldId}-filter`">{{ tr('组类型') }}</label><select :id="`${fieldId}-filter`" v-model="kind" class="select w-full sm:w-48" @change="load(0)"><option value="">{{ tr('全部类型') }}</option><option v-for="type in kinds" :key="type" :value="type">{{ groupKindLabel(type) }}</option></select>
        <button class="btn btn-outline" :disabled="loading">{{ tr('搜索') }}</button><button class="btn btn-ghost" type="button" :disabled="loading" @click="search = ''; kind = ''; load(0)">{{ tr('重置') }}</button>
      </form>
      <div v-if="loading" class="grid min-h-60 place-items-center" role="status" :aria-label="tr('加载中')"><span class="loading loading-spinner loading-md"></span></div>
      <EmptyState v-else-if="failed" type="error" :title="tr('组列表加载失败')" :message="tr('请重试，现有编辑内容会保留。')" />
      <EmptyState v-else-if="!items.length" :title="tr('没有符合条件的组')" :message="tr('创建一个组，或调整搜索和类型筛选。')" />
      <div v-else class="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        <article v-for="group in items" :key="group.id" class="min-w-0 space-y-3 rounded-box border border-base-300 p-4">
          <div class="flex items-center gap-2"><h2 class="min-w-0 flex-1 truncate font-semibold" :title="group.name">{{ group.name }}</h2><span class="badge badge-ghost shrink-0 whitespace-nowrap">{{ groupKindLabel(group.kind) }}</span></div>
          <p class="truncate text-sm opacity-70" :title="group.description">{{ group.description || tr('暂无说明') }}</p><p class="truncate font-mono text-xs" :title="groupSummary(group)">{{ groupSummary(group) }}</p>
          <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs opacity-60"><span v-if="group.user_mode !== 'all'">{{ tr('{0} 条内容', [group.item_count]) }}</span><span>{{ tr('更新于 {0}', [formatDateTime(group.updated_at)]) }}</span></div>
          <div class="flex flex-wrap gap-2"><button type="button" class="btn btn-outline btn-sm" :disabled="busy" @click="edit(group)">{{ tr('查看与编辑') }}</button><button type="button" class="btn btn-ghost btn-sm text-error" :disabled="busy" @click="remove(group)">{{ tr('删除') }}</button></div>
        </article>
      </div>
      <div class="flex flex-wrap items-center justify-between gap-2"><span class="text-xs opacity-60">{{ tr('第 {0} 页', [Math.floor(offset / 20) + 1]) }}</span><div class="flex gap-2"><button type="button" class="btn btn-outline btn-sm" :disabled="loading || offset === 0" @click="load(Math.max(0, offset - 20))">{{ tr('上一页') }}</button><button type="button" class="btn btn-outline btn-sm" :disabled="loading || !hasMore" @click="load(offset + 20)">{{ tr('下一页') }}</button></div></div>
    </div></section>
    <details class="rounded-box border border-base-300 bg-base-100 p-4 sm:p-6"><summary class="cursor-pointer font-semibold">{{ tr('组合预览') }}</summary><div class="mt-4 max-w-2xl space-y-4"><p class="text-sm opacity-60">{{ tr('选择同类型组，查看去重后的合并内容。此操作不会创建任务或修改组。') }}</p><label class="sr-only" :for="`${fieldId}-preview`">{{ tr('预览组类型') }}</label><select :id="`${fieldId}-preview`" v-model="previewKind" class="select w-full sm:max-w-sm"><option v-for="type in kinds" :key="type" :value="type">{{ groupKindLabel(type) }}</option></select><GroupSelect ref="selectorRef" v-model="selection" :kind="previewKind" /></div></details>
    <ConfirmDialog ref="confirmDialog" />
    <AppAlert v-for="alert in alerts" :key="alert.id" v-bind="alert" @close="alerts = alerts.filter(item => item.id !== alert.id)" />
  </div>
</template>
