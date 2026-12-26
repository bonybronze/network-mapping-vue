<script setup>
import { computed, onBeforeUnmount, ref, useId, watch } from 'vue'
import { useRoute } from 'vue-router'
import { tr } from '../i18n/index.js'
import { formatDateTime } from '../i18n/time.js'
import AppAlert from '@/components/AppAlert.vue'
import EmptyState from '@/components/EmptyState.vue'
import GroupValueInput from '@/components/GroupValueInput.vue'
import ConfirmDialog from '@/components/ConfirmDialog.vue'
import HelpTooltip from '@/components/HelpTooltip.vue'
import { useUnsavedChanges } from '@/composables/useUnsavedChanges'
import { bindingPayload, generationDefaults, generationForm, generationPayload, generationStatus } from '@/utils/taskGeneration'
import http from '@/utils/http'

const route = useRoute()
const scannerId = computed(() => String(route.params.id || ''))
const fieldId = useId()
const loading = ref(true), saving = ref(false), loadFailed = ref(false), forbidden = ref(false)
const policies = ref([]), defaults = ref(structuredClone(generationDefaults)), scanner = ref(null)
const binding = ref(null), bindingSaved = ref(''), bindingRevision = ref(0)
const editor = ref(null), editorSaved = ref(''), preview = ref(null), previewing = ref(false), previewError = ref('')
const confirmDialog = ref(null), alerts = ref([])
const advanced = ref(false)
const pendingGroups = ref(0)
const policyDropdown = ref(null)
const bindingDirty = computed(() => binding.value && JSON.stringify(binding.value) !== bindingSaved.value)
const editorDirty = computed(() => editor.value && (pendingGroups.value > 0 || JSON.stringify(editor.value) !== editorSaved.value))
const dirty = computed(() => bindingDirty.value || editorDirty.value)
const selectedPolicy = computed(() => policies.value.find(p => p.id === binding.value?.policy_id))
const editingPolicy = computed(() => policies.value.find(p => p.id === editor.value?.id))
const numericFields = [
  { key: 'ipv4_task_prefix', label: 'IPv4 任务前缀', min: 16, max: 32, help: '任务大小上限。筛选后的较小网段不会扩大。' },
  { key: 'ipv6_task_prefix', label: 'IPv6 任务前缀', min: 112, max: 128, help: '每个 IPv6 任务最多 65536 个地址，默认 /120。' },
  { key: 'pending_low_watermark', label: '队列低水位', min: 0, max: 100, help: '待执行任务低于此值时补充队列，IPv4 与 IPv6 分别计数。' },
  { key: 'pending_high_watermark', label: '队列高水位', min: 1, max: 100, help: '每个地址族补充后的待执行任务上限。' },
  { key: 'interval_seconds', label: '生成检查间隔（秒）', min: 5, max: 86400 },
  { key: 'daily_task_limit', label: '每日任务预算', min: 0, max: 10000, help: '0 表示不限；非零预算按系统设置中的时区逐日累计，该扫描器各地址族共用。' },
  { key: 'daily_address_limit', label: '每日地址预算', min: 0, max: 16777216, help: '0 表示不限；非零预算按系统设置中的时区逐日累计，该扫描器各地址族共用。' },
  { key: 'repeat_after_seconds', label: '正常刷新周期（秒）', min: 30, max: 315360000 },
  { key: 'change_refresh_seconds', label: '变化复查周期（秒）', min: 30, max: 86400 },
  { key: 'failure_backoff_seconds', label: '失败退避基数（秒）', min: 30, max: 86400 },
  { key: 'max_data_age_days', label: '数据最大年龄（天）', min: 1, max: 3650, help: 'ASN 或地理数据库超过此年龄时停止生成，不会取消筛选条件。' },
  { key: 'priority', label: '任务优先级', min: 0, max: 4 },
]
const locationGroups = [{ key: 'locations', label: '包含地区' }, { key: 'excluded_locations', label: '排除地区' }]
let disposed = false, loadVersion = 0, previewVersion = 0, editorOpenVersion = 0
function notify(type, title, description = '') { alerts.value.unshift({ id: crypto.randomUUID(), type, title, description, timeout: type === 'error' ? 12000 : 7000 }) }
function dataOf(response) { if (response.data?.success !== true) throw new Error(tr('任务生成服务响应无效')); return response.data.data }
function errorText(error) { return error.response?.data?.message || error.message || tr('操作失败，请稍后重试') }

async function load({ silent = false } = {}) {
  const version = ++loadVersion, id = scannerId.value
  if (!silent) { loading.value = true; loadFailed.value = false; forbidden.value = false }
  try {
    const responses = await Promise.all([http.get('/api/task-generation/policies'), id ? http.get(`/api/task-generation/scanners/${id}`) : Promise.resolve(null)])
    if (disposed || version !== loadVersion) return
    const catalogue = dataOf(responses[0])
    policies.value = catalogue.items || []
    defaults.value = { ...generationDefaults, ...catalogue.defaults }
    scanner.value = responses[1] ? dataOf(responses[1]) : null
    if (scanner.value && (!silent || !bindingDirty.value)) {
      const value = scanner.value.binding
      bindingRevision.value = value.revision
      binding.value = { mode: value.mode, policy_id: value.policy_id, policy_revision: value.policy_revision, paused: value.paused, accept_global: value.accept_global }
      bindingSaved.value = JSON.stringify(binding.value)
    }
  } catch (error) {
    if (disposed || version !== loadVersion) return
    if (!silent) { loadFailed.value = true; forbidden.value = error.response?.status === 403 }
    else notify('error', tr('加载失败'), errorText(error))
  } finally { if (!disposed && version === loadVersion) loading.value = false }
}

async function discardEditor() {
  if (saving.value) return false
  const version = ++editorOpenVersion
  if (editorDirty.value) {
    const choice = await confirmDialog.value.ask({
      title: tr('未保存的修改'),
      message: tr('当前页面有未保存的修改。是否保存后离开？'),
      confirmText: tr('保存后离开'),
      discardText: tr('放弃修改并离开'),
      cancelText: tr('继续编辑'),
    })
    if (disposed || version !== editorOpenVersion) return false
    if (choice === true) {
      if (!await savePolicy()) return false
    } else if (choice !== 'discard') return false
  }
  if (disposed || version !== editorOpenVersion) return false
  editor.value = null; preview.value = null; previewError.value = ''; previewVersion++
  return true
}
async function edit(policy = null, copy = false) {
  if (saving.value || (editor.value && !await discardEditor())) return
  const version = ++editorOpenVersion
  advanced.value = false
  let formDefaults = defaults.value
  if (!policy) {
    try {
      const response = await http.get('/api/config/scan')
      const ports = response.data?.data?.defaultScanPorts
      if (typeof ports !== 'string' || !ports.trim()) throw new Error('missing default ports')
      formDefaults = { ...defaults.value, ports: ports.trim().replace(/\s*([,-])\s*/g, '$1') }
    } catch {
      if (disposed || version !== editorOpenVersion) return
      notify('warning', tr('无法读取扫描默认设置'), tr('请检查并手动填写目标端口。'))
      formDefaults = { ...defaults.value, ports: '' }
    }
  }
  if (disposed || version !== editorOpenVersion) return
  editor.value = generationForm(policy, formDefaults)
  if (copy) { editor.value.id = null; editor.value.revision = 0; editor.value.name = `${editor.value.name} ${tr('副本')}`.slice(0, 80) }
  editorSaved.value = copy ? '' : JSON.stringify(editor.value)
}

async function savePolicy(apply = false) {
  if (!editor.value || saving.value || pendingGroups.value > 0) return false
  let payload
  try { payload = generationPayload(editor.value) } catch (error) { notify('warning', tr('请检查生成策略'), errorText(error)); return false }
  if (payload.document.pending_low_watermark > payload.document.pending_high_watermark) { notify('warning', tr('队列低水位不能超过高水位')); return false }
  if (apply && editingPolicy.value?.bindings && !await confirmDialog.value.ask({ message: tr('将新版本应用到 {0} 台扫描器，并撤销尚未开始的旧版本任务？运行中的任务继续完成。', [editingPolicy.value.bindings]), confirmText: tr('保存并应用') })) return false
  saving.value = true
  try {
    const id = editor.value.id
    const result = dataOf(await http({ method: id ? 'PUT' : 'POST', url: `/api/task-generation/policies${id ? `/${id}` : ''}`, data: { ...payload, apply_to_bindings: apply } }))
    editor.value = { ...editor.value, id: result.id, revision: result.revision }
    editorSaved.value = JSON.stringify(editor.value)
    notify('success', apply ? tr('新版本已保存并应用') : tr('策略新版本已保存'))
    await load({ silent: true })
    return true
  } catch (error) { notify('error', tr('保存失败'), errorText(error)); return false }
  finally { saving.value = false }
}

function choosePolicy(id) {
  binding.value.policy_id = id
  policyDropdown.value.open = false
}

async function saveBinding() {
  if (!binding.value || saving.value) return false
  if (binding.value.mode === 'custom' && !binding.value.policy_id) { notify('warning', tr('请选择生成策略')); return false }
  saving.value = true
  try {
    dataOf(await http.put(`/api/task-generation/scanners/${scannerId.value}`, bindingPayload(binding.value, bindingRevision.value)))
    bindingSaved.value = JSON.stringify(binding.value)
    await load({ silent: true })
    notify('success', tr('扫描器任务生成设置已保存'))
    return true
  } catch (error) { notify('error', tr('保存失败'), errorText(error)); return false }
  finally { saving.value = false }
}
async function saveAll() {
  if (editorDirty.value && !await savePolicy()) return false
  if (bindingDirty.value && !await saveBinding()) return false
  return true
}
useUnsavedChanges(dirty, saveAll, confirmDialog)

async function previewPolicy() {
  if (pendingGroups.value > 0) return
  let payload
  try { payload = generationPayload(editor.value).document } catch (error) { notify('warning', tr('请检查生成策略'), errorText(error)); return }
  const version = ++previewVersion
  previewing.value = true; preview.value = null; previewError.value = ''
  try {
    const result = dataOf(await http.post('/api/task-generation/preview', payload))
    if (!disposed && version === previewVersion) preview.value = result
  } catch (error) { if (!disposed && version === previewVersion) previewError.value = errorText(error) }
  finally { if (!disposed && version === previewVersion) previewing.value = false }
}
async function archive(policy) {
  if (saving.value || !await confirmDialog.value.ask({ message: tr('归档策略“{0}”？绑定它的 {1} 台扫描器将关闭自动任务，待执行任务将撤销。', [policy.name, policy.bindings]), confirmText: tr('归档策略'), danger: true })) return
  saving.value = true
  try {
    dataOf(await http.delete(`/api/task-generation/policies/${policy.id}`, { data: { expected_revision: policy.revision } }))
    if (editor.value?.id === policy.id) editor.value = null
    notify('success', tr('策略已归档')); await load({ silent: true })
  } catch (error) { notify('error', tr('操作失败，请稍后重试'), errorText(error)) }
  finally { saving.value = false }
}
watch(() => binding.value?.policy_id, (id, previous) => {
  if (id && previous !== undefined && id !== previous) binding.value.policy_revision = policies.value.find(p => p.id === id)?.revision || null
})
watch(editor, () => { previewVersion++; previewing.value = false; preview.value = null; previewError.value = '' }, { deep: true })
watch(scannerId, () => { editorOpenVersion++; editor.value = null; binding.value = null; load() }, { immediate: true })
onBeforeUnmount(() => { disposed = true; loadVersion++; previewVersion++; editorOpenVersion++ })
</script>

<template>
  <div class="page-shell space-y-6">
    <ConfirmDialog ref="confirmDialog" />
    <AppAlert v-for="alert in alerts" :key="alert.id" v-bind="alert" @close="alerts = alerts.filter(a => a.id !== alert.id)" />
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div class="min-w-0"><h1 class="text-2xl font-bold">{{ tr('任务生成策略') }}</h1><p class="mt-1 break-words text-sm opacity-70">{{ scanner?.scanner_name || tr('管理可复用策略，为不同扫描器设置独立目标和生成节奏。') }}</p></div>
      <router-link v-if="scannerId" :to="{ name: 'scanner-detail', params: { id: scannerId } }" class="btn btn-ghost btn-sm">{{ tr('返回扫描器') }}</router-link>
      <router-link v-else to="/scanner" class="btn btn-ghost btn-sm">{{ tr('扫描器') }}</router-link>
    </div>
    <div v-if="loading" class="flex justify-center p-12"><span class="loading loading-spinner loading-lg" :aria-label="tr('加载中')"></span></div>
    <div v-else-if="loadFailed" class="space-y-3"><EmptyState :title="forbidden ? tr('仅管理员可以管理任务生成策略') : tr('加载失败')" :message="tr('请检查权限与网络连接后重试。')" /><button class="btn btn-outline btn-sm" @click="load()">{{ tr('重试') }}</button></div>
    <template v-else>
      <section v-if="scanner && binding" class="card border border-base-300 bg-base-100 shadow-sm">
        <div class="card-body gap-4">
          <h2 class="card-title">{{ tr('扫描器任务生成') }}</h2>
          <div class="control-row flex flex-wrap items-end gap-3">
            <fieldset class="fieldset min-w-48"><label :for="`${fieldId}-mode`" class="fieldset-legend">{{ tr('生成模式') }}</label><select :id="`${fieldId}-mode`" v-model="binding.mode" class="select w-full" :disabled="saving"><option value="global">{{ tr('使用全局自动任务池') }}</option><option value="custom">{{ tr('使用指定生成策略') }}</option><option value="disabled">{{ tr('关闭自动任务') }}</option></select></fieldset>
            <fieldset v-if="binding.mode === 'custom'" class="fieldset min-w-0 basis-56 flex-1">
              <span :id="`${fieldId}-policy-label`" class="fieldset-legend">{{ tr('绑定策略') }}</span>
              <details ref="policyDropdown" class="dropdown w-full" @keydown.esc="policyDropdown.open = false" @focusout="!$event.currentTarget.contains($event.relatedTarget) && (policyDropdown.open = false)">
                <summary class="select w-full min-w-0" :aria-labelledby="`${fieldId}-policy-label`" :aria-disabled="saving" @click="saving && $event.preventDefault()"><span class="block min-w-0 truncate" :title="selectedPolicy?.name">{{ selectedPolicy ? `${selectedPolicy.name} · v${selectedPolicy.revision}` : tr('请选择生成策略') }}</span></summary>
                <ul class="dropdown-content menu z-30 mt-2 max-h-64 w-full overflow-y-auto rounded-box border border-base-300 bg-base-100 p-2 shadow-lg">
                  <li><button type="button" :disabled="saving" @click="choosePolicy(null)">{{ tr('请选择生成策略') }}</button></li>
                  <li v-for="policy in policies" :key="policy.id"><button type="button" class="break-all" :class="{ 'menu-active': policy.id === binding.policy_id }" :disabled="saving" @click="choosePolicy(policy.id)">{{ policy.name }} · v{{ policy.revision }}</button></li>
                </ul>
              </details>
            </fieldset>
            <button class="btn btn-neutral" :disabled="saving || !bindingDirty" @click="saveBinding">{{ tr('保存扫描器设置') }}</button>
          </div>
          <template v-if="binding.mode === 'custom'">
            <div class="flex flex-wrap items-center gap-3 text-sm"><span>{{ tr('绑定版本') }}：v{{ binding.policy_revision || '—' }}</span><button v-if="selectedPolicy && selectedPolicy.revision !== binding.policy_revision" class="btn btn-outline btn-sm" :disabled="saving" @click="binding.policy_revision = selectedPolicy.revision">{{ tr('使用最新版本') }}</button><span class="opacity-60">{{ tr('策略保存新版本后，当前绑定保持原版本，直到显式应用。') }}</span></div>
            <div class="flex flex-wrap gap-x-6 gap-y-3"><label class="flex min-h-10 cursor-pointer items-center gap-2"><input v-model="binding.paused" type="checkbox" class="toggle toggle-sm" :disabled="saving" />{{ tr('暂停生成') }}</label><label class="flex min-h-10 cursor-pointer items-center gap-2"><input v-model="binding.accept_global" type="checkbox" class="checkbox checkbox-sm" :disabled="saving" />{{ tr('空闲时接收全局自动任务') }}</label></div>
            <p class="text-sm opacity-70">{{ tr('暂停仅停止补充，已入队任务继续执行。关闭自动任务会撤销该扫描器未开始的策略任务，其他来源任务不受影响。') }}</p>
          </template>
          <details v-if="scanner.effective_policy" class="rounded-box border border-base-300 p-3 text-sm">
            <summary class="cursor-pointer break-words font-medium">{{ tr('当前生效条件') }} · {{ scanner.effective_policy.name }} · v{{ scanner.effective_policy.revision }}</summary>
            <div class="mt-3 grid min-w-0 gap-2 break-words sm:grid-cols-2">
              <p>{{ tr('目标网段') }}：{{ scanner.effective_policy.document.cidrs.join(', ') || tr('使用平台授权网段') }}</p>
              <p>{{ tr('包含 ASN') }}：{{ scanner.effective_policy.document.asns.map(n => `AS${n}`).join(', ') || tr('不限制') }}</p>
              <p>{{ tr('包含地区') }}：{{ scanner.effective_policy.document.locations.map(l => [l.country, l.region, l.city_id].filter(Boolean).join(' / ')).join(', ') || tr('不限制') }}</p>
              <p>{{ tr('端口') }}：{{ scanner.effective_policy.document.ports }}</p>
            </div>
          </details>
          <div class="flex flex-wrap gap-4 text-sm"><span>{{ tr('待执行') }}：{{ scanner.queue.pending }}</span><span>{{ tr('运行中') }}：{{ scanner.queue.running }}</span><button class="btn btn-ghost btn-xs" :disabled="saving" @click="load({ silent: true })">{{ tr('刷新状态') }}</button></div>
          <div v-if="binding.mode === 'custom'" class="grid gap-3 sm:grid-cols-2">
            <div v-for="state in scanner.states" :key="state.address_family" class="min-w-0 rounded-box border border-base-300 p-3 text-sm"><p class="font-medium">{{ state.address_family.toUpperCase() }} · {{ binding.paused ? tr('暂停生成') : generationStatus(state.status) }}</p><p v-if="state.detail" class="mt-1 break-words text-error">{{ state.detail }}</p><p class="mt-1 break-words opacity-70">{{ tr('覆盖轮次') }}：{{ state.coverage_round }} · {{ tr('游标') }}：{{ state.cursor }}</p><p class="mt-1 opacity-60">{{ formatDateTime(state.updated_at) }}</p></div>
          </div>
        </div>
      </section>

      <section class="card border border-base-300 bg-base-100 shadow-sm"><div class="card-body gap-4">
        <div class="flex flex-wrap items-center justify-between gap-3"><h2 class="card-title">{{ tr('策略库') }}</h2><button class="btn btn-neutral btn-sm" :disabled="saving" @click="edit()">{{ tr('新建策略') }}</button></div>
        <p class="text-sm opacity-70">{{ tr('ASN 与地理条件仅筛选平台授权网段。多 ASN 取并集，ASN 与地区取交集，排除条件优先。') }}</p>
        <EmptyState v-if="!policies.length" :title="tr('暂无生成策略')" :message="tr('创建策略后，可在扫描器详情中绑定并启用。')" />
        <div v-else class="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          <article v-for="policy in policies" :key="policy.id" class="min-w-0 rounded-box border border-base-300 p-4">
            <div class="flex items-center gap-2"><span class="min-w-0 flex-1 truncate font-semibold" :title="policy.name">{{ policy.name }}</span><span class="badge badge-ghost shrink-0 whitespace-nowrap">v{{ policy.revision }}</span></div>
            <p class="mt-2 text-sm opacity-70">{{ tr('{0} 台扫描器绑定', [policy.bindings]) }} · {{ policy.document.strategy === 'smart_refresh' ? tr('智能刷新') : tr('顺序覆盖') }}</p>
            <div class="mt-3 flex flex-wrap gap-2"><button class="btn btn-outline btn-sm" :disabled="saving" @click="edit(policy)">{{ tr('编辑') }}</button><button class="btn btn-ghost btn-sm" :disabled="saving" @click="edit(policy, true)">{{ tr('复制') }}</button><button class="btn btn-ghost btn-sm text-error" :disabled="saving" @click="archive(policy)">{{ tr('归档') }}</button></div>
          </article>
        </div>
      </div></section>

      <div v-if="editor" class="modal modal-open" role="dialog" aria-modal="true" :aria-label="editor.id ? tr('编辑策略') : tr('新建策略')">
      <form class="modal-box w-11/12 max-w-4xl max-h-[85vh] overflow-y-auto" @submit.prevent="savePolicy()" @invalid.capture="advanced = true">
        <div class="flex flex-col gap-5">
          <h2 class="card-title">{{ editor.id ? tr('编辑策略') : tr('新建策略') }}</h2>
          <fieldset class="fieldset"><label :for="`${fieldId}-name`" class="fieldset-legend">{{ tr('策略名称') }}</label><input :id="`${fieldId}-name`" v-model="editor.name" required maxlength="80" class="input w-full" :disabled="saving" /></fieldset>
          <div class="grid items-start gap-4 md:grid-cols-2">
            <fieldset class="fieldset min-w-0">
              <label :for="`${fieldId}-cidrs`" class="fieldset-legend">{{ tr('目标网段') }}</label>
              <GroupValueInput :input-id="`${fieldId}-cidrs`" v-model="editor.cidrsText" kind="ip" :maximum="64" :disabled="saving" @pending="pendingGroups += $event" />
              <p class="text-xs opacity-60">{{ tr('每行一个 CIDR，可留空。目标网段和包含 ASN 至少填写一项；只填 ASN 时在平台授权范围内筛选。') }}</p>
            </fieldset>
            <fieldset class="fieldset min-w-0">
              <label :for="`${fieldId}-excluded`" class="fieldset-legend">{{ tr('排除网段') }}</label>
              <GroupValueInput :input-id="`${fieldId}-excluded`" v-model="editor.excludedText" kind="ip" :maximum="128" :disabled="saving" @pending="pendingGroups += $event" />
            </fieldset>
            <fieldset class="fieldset min-w-0">
              <label :for="`${fieldId}-asns`" class="fieldset-legend"><HelpTooltip :content="tr('使用所选数据源的 ASN 归属。多个值以逗号或空白分隔，留空不限制。')">{{ tr('包含 ASN') }}</HelpTooltip></label>
              <GroupValueInput :input-id="`${fieldId}-asns`" v-model="editor.asnsText" kind="asn" :maximum="128" :disabled="saving" @pending="pendingGroups += $event" />
            </fieldset>
            <fieldset class="fieldset min-w-0">
              <label :for="`${fieldId}-excluded-asns`" class="fieldset-legend">{{ tr('排除 ASN') }}</label>
              <GroupValueInput :input-id="`${fieldId}-excluded-asns`" v-model="editor.excludedAsnsText" kind="asn" :maximum="128" :disabled="saving" @pending="pendingGroups += $event" />
            </fieldset>
          </div>
          <div class="grid items-start gap-4 md:grid-cols-3">
            <fieldset class="fieldset"><label :for="`${fieldId}-strategy`" class="fieldset-legend">{{ tr('生成算法') }}</label><select :id="`${fieldId}-strategy`" v-model="editor.document.strategy" class="select w-full" :disabled="saving"><option value="smart_refresh">{{ tr('智能刷新') }}</option><option value="sequential_subnet">{{ tr('顺序覆盖') }}</option></select></fieldset>
            <fieldset class="fieldset"><label :for="`${fieldId}-profile`" class="fieldset-legend">{{ tr('扫描配置') }}</label><select :id="`${fieldId}-profile`" v-model="editor.document.scan_profile" class="select w-full" :disabled="saving"><option value="full_scan">{{ tr('全部') }}</option><option value="vulnerability_scan">{{ tr('漏洞扫描') }}</option><option value="udp_inventory">{{ tr('UDP 服务识别') }}</option><option value="port_only">{{ tr('仅端口') }}</option><option value="service_inventory">{{ tr('服务识别') }}</option></select></fieldset>
            <fieldset class="fieldset min-w-0">
              <label :for="`${fieldId}-ports`" class="fieldset-legend">{{ tr('端口') }}</label>
              <GroupValueInput :input-id="`${fieldId}-ports`" v-model="editor.document.ports" kind="port" :disabled="saving" @pending="pendingGroups += $event" />
            </fieldset>
          </div>
          <div class="flex justify-end border-t border-base-300 pt-3 mt-3"><button type="button" class="btn btn-ghost btn-sm" :aria-expanded="advanced" @click="advanced = !advanced">{{ tr('高级设置') }} <span aria-hidden="true">{{ advanced ? '−' : '+' }}</span></button></div>
          <Transition name="advanced">
            <div v-show="advanced" class="advanced-content space-y-4">
          <section v-for="group in locationGroups" :key="group.key" class="space-y-3 rounded-box border border-base-300 p-4">
            <div class="flex flex-wrap items-center justify-between gap-2"><h3 class="font-semibold">{{ tr(group.label) }}</h3><button type="button" class="btn btn-outline btn-sm" :disabled="saving || editor.document[group.key].length >= 64" @click="editor.document[group.key].push({ country: '', region: null, city_id: null })">{{ tr('添加地理条件') }}</button></div>
            <p class="text-sm opacity-60">{{ tr('同一行的条件取交集，不同行取并集。地理归属未知时不匹配包含条件。') }}</p>
            <div v-for="(location, index) in editor.document[group.key]" :key="index" class="control-row grid grid-cols-1 items-end gap-3 sm:grid-cols-[1fr_1fr_1fr_auto]">
              <fieldset class="fieldset min-w-0"><label :for="`${fieldId}-${group.key}-${index}-country`" class="fieldset-legend">{{ tr('国家代码') }}</label><input :id="`${fieldId}-${group.key}-${index}-country`" v-model="location.country" class="input w-full uppercase" placeholder="CN" minlength="2" maxlength="2" required :disabled="saving" /></fieldset>
              <fieldset class="fieldset min-w-0"><label :for="`${fieldId}-${group.key}-${index}-region`" class="fieldset-legend"><HelpTooltip :content="tr('使用 MaxMind 行政区代码，例如中国上海为 31。留空表示该国全部地区。')">{{ tr('行政区代码') }}</HelpTooltip></label><input :id="`${fieldId}-${group.key}-${index}-region`" v-model="location.region" class="input w-full" placeholder="31" maxlength="8" :disabled="saving" /></fieldset>
              <fieldset class="fieldset min-w-0"><label :for="`${fieldId}-${group.key}-${index}-city`" class="fieldset-legend"><HelpTooltip :content="tr('使用数据源中的城市 GeoNames ID，留空不限制城市。')">{{ tr('城市 ID') }}</HelpTooltip></label><input :id="`${fieldId}-${group.key}-${index}-city`" v-model.number="location.city_id" type="number" min="1" max="4294967295" class="input w-full" :disabled="saving" /></fieldset>
              <button type="button" class="btn btn-ghost text-error" :disabled="saving" @click="editor.document[group.key].splice(index, 1)">{{ tr('移除') }}</button>
            </div>
          </section>
          <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <fieldset v-for="field in numericFields" :key="field.key" class="fieldset min-w-0"><label :for="`${fieldId}-${field.key}`" class="fieldset-legend"><HelpTooltip v-if="field.help" :content="tr(field.help)">{{ tr(field.label) }}</HelpTooltip><span v-else>{{ tr(field.label) }}</span></label><input :id="`${fieldId}-${field.key}`" v-model.number="editor.document[field.key]" type="number" :min="field.min" :max="field.max" step="1" required class="input w-full" :disabled="saving" /></fieldset>
          </div>
            </div>
          </Transition>
          <p class="text-sm opacity-60">{{ tr('预览不会创建任务、推进游标或占用预算。保存新版本不会自动修改现有绑定。') }}</p>
          <div v-if="previewError" class="alert alert-error break-words" role="alert">{{ previewError }}</div>
          <div v-if="preview" class="space-y-2 rounded-box border border-base-300 p-4 text-sm">
            <p class="break-words font-semibold">{{ tr('完整匹配结果：{0} 个地址；{1} 个任务；{2} 个网段', [preview.total_addresses, preview.total_tasks, preview.block_count]) }}</p>
            <p v-if="preview.total_tasks === '0'" class="text-warning">{{ tr('无匹配目标，请检查授权范围与筛选条件。') }}</p>
            <p class="break-all opacity-60">{{ tr('数据快照') }}：{{ preview.snapshot }}</p>
            <template v-if="preview.samples?.length">
              <p class="opacity-70">{{ tr('下方仅展示 {0} 个任务目标样例（最多 10 个），完整匹配总量见上方统计。', [preview.samples.length]) }}</p>
              <ul class="list-inside list-disc break-all font-mono"><li v-for="sample in preview.samples" :key="sample">{{ sample }}</li></ul>
            </template>
          </div>
          <div class="flex flex-wrap items-center justify-end gap-3"><button type="button" class="btn btn-outline" :disabled="saving || previewing || pendingGroups > 0" @click="previewPolicy"><span v-if="previewing" class="loading loading-spinner loading-xs"></span>{{ tr('预览匹配范围') }}</button><button type="button" class="btn btn-ghost" :disabled="saving" @click="discardEditor">{{ tr('取消') }}</button><button type="submit" class="btn btn-neutral" :disabled="saving || !editorDirty || pendingGroups > 0">{{ tr('保存新版本') }}</button><button v-if="editingPolicy?.bindings" type="button" class="btn btn-secondary" :disabled="saving || !editorDirty || pendingGroups > 0" @click="savePolicy(true)">{{ tr('保存并应用到绑定扫描器') }}</button></div>
        </div>
      </form>
      </div>

      <section v-if="scanner?.runs?.length" class="card border border-base-300 bg-base-100 shadow-sm"><div class="card-body"><h2 class="card-title">{{ tr('最近生成记录') }}</h2><div class="overflow-x-auto"><table class="table table-sm"><thead><tr><th>{{ tr('时间') }}</th><th>{{ tr('地址族') }}</th><th>{{ tr('状态') }}</th><th>{{ tr('生成任务') }}</th><th>{{ tr('地址数') }}</th><th>{{ tr('跳过重复') }}</th></tr></thead><tbody><tr v-for="run in scanner.runs" :key="run.id"><td class="whitespace-nowrap">{{ formatDateTime(run.created_at) }}</td><td>{{ run.address_family }}</td><td>{{ generationStatus(run.status) }}</td><td>{{ run.generated }}</td><td>{{ run.addresses }}</td><td>{{ run.skipped_recent }}</td></tr></tbody></table></div></div></section>
    </template>
  </div>
</template>

<style scoped>
.advanced-content { display: grid; grid-template-rows: 1fr; }
.advanced-enter-active, .advanced-leave-active { transition: opacity 220ms ease, transform 220ms ease; }
.advanced-enter-from, .advanced-leave-to { opacity: 0; transform: translateY(-0.5rem); }
@media (prefers-reduced-motion: reduce) { .advanced-enter-active, .advanced-leave-active { transition: none; } }
</style>
