<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue'
import AppAlert from '@/components/AppAlert.vue'
import CdnDetailCard from '@/components/CdnDetailCard.vue'
import CdnRebuildStatus from '@/components/CdnRebuildStatus.vue'
import ConfirmDialog from '@/components/ConfirmDialog.vue'
import EmptyState from '@/components/EmptyState.vue'
import GroupValueInput from '@/components/GroupValueInput.vue'
import HelpTooltip from '@/components/HelpTooltip.vue'
import TablePagination from '@/components/TablePagination.vue'
import { tr } from '@/i18n/index.js'
import { addCalendarDays, calendarDate, calendarMidnight, formatDate, formatDateTime, timeSettings, timezoneOffsetLabel } from '@/i18n/time.js'
import {
  cdnFrontingLabel,
  cdnKindLabel,
  cdnSignalLabel,
  cdnStrengthLabel,
} from '@/utils/cdn.js'
import http from '@/utils/http'

const activeTab = ref('datasets')
const loading = ref(true)
const initialized = ref(false)
const actionKey = ref('')
const alert = ref(null)
const confirmDialog = ref(null)
const rebuildDialog = ref(null)
const rebuildExpanded = ref(false)
const rebuildScope = ref('range')
const rebuildStart = ref('')
const rebuildEnd = ref('')
const rebuildToday = ref('')
const rebuildError = ref('')
const rebuildStatus = ref(null)
const lastRebuildAt = ref(null)
const rebuildStatusLoaded = ref(false)

const providers = ref([])
const datasets = ref([])
const rules = ref([])
const coverage = ref(null)
const coverageLoading = ref(false)
const coverageError = ref('')
let coverageDirty = true
const settings = reactive({
  feeds_enabled: false,
  refresh_interval_hours: 24,
  auto_activate: true,
  max_change_ratio: 0.5,
  scan_policy: {
    manual: 'full',
    domain_scope: 'web_ports',
    automatic: 'web_ports',
    monitor: 'web_ports',
  },
  multi_view_dns: {
    enabled: false,
    client_subnets: ['1.1.1.0/24', '8.8.8.0/24', '114.114.114.0/24', '195.46.39.0/24'],
    max_active_tasks: 50,
    max_domains_per_task: 2000,
  },
})
const subnetsText = ref(settings.multi_view_dns.client_subnets.join('\n'))
const subnetsDraft = ref('')

const uploadSource = ref('azure_frontdoor')
const uploadInput = ref(null)

const providerQuery = ref('')
const providerPage = ref(1)
const providerPageSize = ref(10)
const providerForm = reactive({
  editing: false,
  builtin: false,
  id: '',
  name: '',
  kind: 'cdn',
  self_operated: true,
  enabled: true,
})

const ruleEditorOpen = ref(false)
const ruleQuery = ref('')
const ruleSourceFilter = ref('all')
const ruleSignalFilter = ref('all')
const ruleProviderFilter = ref('all')
const rulePage = ref(1)
const rulePageSize = ref(10)
const ruleDetailDialog = ref(null)
const viewingRule = ref(null)
const viewingValueQuery = ref('')
const ruleValueDraft = ref('')
const ruleBatchFailure = ref(null)

const ruleForm = reactive({
  id: null,
  provider_id: 'cloudflare',
  signal: 'ip_range',
  strength: 'strong',
  dedicated: false,
  value: '',
  override_rule_id: '',
  enabled: true,
  note: '',
})

const lookupForm = reactive({ mode: 'ip', target: '', asn: '', cname: '', headers: '' })
const lookupResult = ref(null)
const lookupFronting = ref('')
let lookupRequest

watch(lookupForm, () => {
  lookupRequest?.abort()
  lookupResult.value = null
  lookupFronting.value = ''
}, { flush: 'sync' })

const busy = computed(() => loading.value || Boolean(actionKey.value))
const lastRebuildLabel = computed(() => {
  if (lastRebuildAt.value) return tr('最近识别于 {0}', [formatDateTime(lastRebuildAt.value)])
  if (rebuildStatusLoaded.value || initialized.value) return tr('尚未重新识别')
  return ''
})
const rebuildDatesValid = computed(() => /^\d{4}-\d{2}-\d{2}$/.test(rebuildStart.value)
  && /^\d{4}-\d{2}-\d{2}$/.test(rebuildEnd.value)
  && rebuildStart.value <= rebuildEnd.value && rebuildEnd.value <= rebuildToday.value)
const rebuildRange = computed(() => {
  if (!rebuildDatesValid.value || rebuildScope.value === 'all') return null
  try {
    const startAt = calendarMidnight(rebuildStart.value)
    const endAt = calendarMidnight(addCalendarDays(rebuildEnd.value, 1))
    if (startAt >= endAt) return null
    const startOffset = timezoneOffsetLabel(startAt)
    const endOffset = timezoneOffsetLabel(Date.parse(endAt) - 1)
    const offset = startOffset === endOffset ? startOffset : `${startOffset} → ${endOffset}`
    return tr('{0} 至 {1}（{2}）', [formatDate(rebuildStart.value), formatDate(rebuildEnd.value), offset])
  } catch {
    return null
  }
})
const rebuildScopeLabel = computed(() => (rebuildScope.value === 'all' ? tr('全部数据') : (rebuildRange.value || tr('请选择有效的日期范围。'))))
const providerMap = computed(() => new Map(providers.value.map(p => [p.id, p])))
const filteredProviders = computed(() => {
  const q = providerQuery.value.trim().toLowerCase()
  if (!q) return providers.value
  return providers.value.filter(p => `${p.id} ${p.name} ${p.kind}`.toLowerCase().includes(q))
})
const providerTotalPages = computed(() => Math.max(1, Math.ceil(filteredProviders.value.length / providerPageSize.value)))
const paginatedProviders = computed(() => {
  const safePage = Math.min(Math.max(1, providerPage.value), providerTotalPages.value)
  const start = (safePage - 1) * providerPageSize.value
  return filteredProviders.value.slice(start, start + providerPageSize.value)
})

watch([providerQuery, providerPageSize], () => {
  providerPage.value = 1
})
watch(providerTotalPages, (total) => {
  if (providerPage.value > total) providerPage.value = total
})
const activeDatasetsCount = computed(() => datasets.value.filter(ds => ds.status === 'active').length)
const stagedDatasetsCount = computed(() => datasets.value.filter(ds => ds.status === 'staged').length)
const enabledRulesCount = computed(() => rules.value.filter(r => r.enabled).length)
const customRulesCount = computed(() => rules.value.filter(r => r.source === 'custom').length)
const conflictCount = computed(() => Number(coverage.value?.total_conflicts || 0))
const responseOnlyAsns = computed(() => coverage.value?.response_only_asns ?? coverage.value?.uncovered_asns ?? [])
const webBackfillCount = computed(() => coverage.value?.web_backfill_candidates ?? 0)

const filteredRules = computed(() => {
  const q = ruleQuery.value.trim().toLowerCase()
  return rules.value.filter((rule) => {
    if (ruleSourceFilter.value !== 'all' && rule.source !== ruleSourceFilter.value) return false
    if (ruleSignalFilter.value !== 'all' && rule.signal !== ruleSignalFilter.value) return false
    if (ruleProviderFilter.value !== 'all' && rule.provider_id !== ruleProviderFilter.value) return false
    if (!q) return true
    const metadata = `${rule.id} ${rule.provider_id} ${providerName(rule.provider_id)} ${rule.signal} ${rule.note || ''} ${rule.override_rule_id || ''}`
    return metadata.toLowerCase().includes(q)
      || (rule.values || []).some(value => String(value).toLowerCase().includes(q))
  })
})
const ruleTotalPages = computed(() => Math.max(1, Math.ceil(filteredRules.value.length / rulePageSize.value)))
const paginatedRules = computed(() => {
  const safePage = Math.min(Math.max(1, rulePage.value), ruleTotalPages.value)
  const start = (safePage - 1) * rulePageSize.value
  return filteredRules.value.slice(start, start + rulePageSize.value)
})
const filteredViewingValues = computed(() => {
  const list = viewingRule.value?.values || []
  const q = viewingValueQuery.value.trim().toLowerCase()
  if (!q) return list
  return list.filter(v => String(v).toLowerCase().includes(q))
})

watch([ruleQuery, ruleSourceFilter, ruleSignalFilter, ruleProviderFilter, rulePageSize], () => {
  rulePage.value = 1
})
watch(ruleTotalPages, (total) => {
  if (rulePage.value > total) rulePage.value = total
})

const signalOptions = ['ip_range', 'asn', 'cname_suffix', 'header', 'tls_name', 'tls_issuer', 'port_profile']
const kindOptions = ['cdn', 'waf', 'edge_proxy', 'cloud_hosting']
const ruleGroupKind = computed(() => {
  if (ruleForm.signal === 'ip_range') return 'ip'
  if (ruleForm.signal === 'asn') return 'asn'
  if (ruleForm.signal === 'port_profile') return 'port'
  return null
})

watch(() => ruleForm.signal, () => {
  ruleValueDraft.value = ''
  ruleBatchFailure.value = null
})

const scanPolicyItems = computed(() => [
  { key: 'manual', label: tr('手动 / 搜索'), hint: tr('用户显式发起的扫描任务') },
  { key: 'domain_scope', label: tr('域名范围端口'), hint: tr('域名发现派生的端口扫描') },
  { key: 'automatic', label: tr('自动目标生成'), hint: tr('策略驱动的自动网段任务') },
  { key: 'monitor', label: tr('监控任务'), hint: tr('周期性目标监控任务') },
])

const ruleValuePlaceholder = computed(() => {
  switch (ruleForm.signal) {
    case 'ip_range': return '203.0.113.0/24'
    case 'asn': return 'AS13335'
    case 'cname_suffix': return '*cdn*.example.net'
    case 'header': return 'x-cdn-*: *mycdn*'
    case 'tls_name': return '*.edge-*.example.net'
    case 'tls_issuer': return '*Cloudflare*'
    case 'port_profile': return '80,443,8080,8443'
    default: return ''
  }
})

const ruleValueHint = computed(() => {
  if (ruleForm.signal === 'header') {
    return tr('支持 *（任意字符）和 ?（单字符）通配符；可填请求头/响应头名（如 x-akamai-*）或「头名称: 值模式」（如 server: *cloudflare*）。')
  }
  if (['cname_suffix', 'tls_name', 'tls_issuer'].includes(ruleForm.signal)) {
    return tr('支持 *（任意字符）和 ?（单字符）通配符，不区分大小写。')
  }
  return ''
})

function notify(type, title, description = '') {
  alert.value = { type, title, description }
}

function errMsg(e) {
  return e?.response?.data?.message || e?.message || tr('请求失败')
}

function providerName(id) {
  return providerMap.value.get(id)?.name || id
}

function datasetStatusLabel(status) {
  switch (status) {
    case 'active': return tr('已激活')
    case 'staged': return tr('待确认')
    case 'superseded': return tr('已替代')
    case 'rejected': return tr('已拒绝')
    default: return status || '-'
  }
}

function datasetStatusBadgeClass(status) {
  switch (status) {
    case 'active': return 'badge-success'
    case 'staged': return 'badge-warning'
    case 'rejected': return 'badge-error'
    default: return 'badge-ghost'
  }
}

function ruleSourceLabel(source) {
  switch (source) {
    case 'custom': return tr('自定义')
    case 'builtin': return tr('内置')
    case 'web_detection': return tr('Web 检测')
    case 'official_feed': return tr('官方源')
    default: return source || '-'
  }
}

function ruleSourceBadgeClass(source) {
  switch (source) {
    case 'custom': return 'badge-info'
    case 'official_feed': return 'badge-primary'
    case 'web_detection': return 'badge-secondary'
    default: return 'badge-neutral'
  }
}

function openRuleDetail(rule) {
  viewingRule.value = rule
  viewingValueQuery.value = ''
  ruleDetailDialog.value?.showModal()
}

function closeRuleDetail() {
  ruleDetailDialog.value?.close()
  viewingRule.value = null
}

function openNewRuleForm() {
  resetRuleForm()
  ruleEditorOpen.value = true
}

function disableBuiltinRule(rule) {
  resetRuleForm()
  ruleForm.provider_id = rule.provider_id
  ruleForm.signal = rule.signal || 'ip_range'
  ruleForm.strength = rule.strength || 'strong'
  ruleForm.override_rule_id = rule.id
  ruleForm.note = tr('禁用内置规则 {0}', [rule.id])
  ruleEditorOpen.value = true
}

function scanPolicyLabel(mode) {
  switch (mode) {
    case 'full': return tr('正常扫描 (full)')
    case 'web_ports': return tr('仅 Web 端口 (web_ports)')
    case 'skip': return tr('跳过 CDN (skip)')
    default: return mode
  }
}

function formatDiffSummary(diff) {
  if (!diff || typeof diff !== 'object') return { text: '—', blocked: false }
  const prev = diff.previous_count
  const next = diff.new_count
  const blocked = Boolean(diff.auto_activation_blocked)
  if (prev === null || prev === undefined) {
    return { text: tr('首次导入'), blocked }
  }
  const delta = Number(next || 0) - Number(prev)
  const sign = delta > 0 ? `+${delta}` : `${delta}`
  const ratio = typeof diff.change_ratio === 'number'
    ? ` (${(diff.change_ratio * 100).toFixed(1)}%)`
    : ''
  return { text: `${prev} → ${next} (${sign})${ratio}`, blocked }
}

async function loadAll() {
  loading.value = true
  try {
    const [p, d, s] = await Promise.all([
      http.get('/api/cdn/providers'),
      http.get('/api/cdn/datasets'),
      http.get('/api/cdn/settings'),
      loadRules(),
    ])
    providers.value = p.data?.data || []
    datasets.value = d.data?.data || []
    if (s.data?.data) {
      Object.assign(settings, s.data.data)
      if (s.data.data.scan_policy) Object.assign(settings.scan_policy, s.data.data.scan_policy)
      if (s.data.data.multi_view_dns) {
        Object.assign(settings.multi_view_dns, s.data.data.multi_view_dns)
        subnetsText.value = (settings.multi_view_dns.client_subnets || []).join('\n')
      }
    }
    initialized.value = true
  } catch (e) {
    notify('error', tr('CDN 数据加载失败'), errMsg(e))
  } finally {
    loading.value = false
  }
}

async function loadRules() {
  coverageDirty = true
  const response = await http.get('/api/cdn/rules/all')
  rules.value = response.data?.data || []
}

async function loadCoverage() {
  if (coverageLoading.value || !coverageDirty) return
  coverageLoading.value = true
  coverageError.value = ''
  coverageDirty = false
  try {
    const response = await http.get('/api/cdn/coverage')
    coverage.value = response.data.data
  } catch (e) {
    coverageDirty = true
    coverageError.value = errMsg(e)
  } finally {
    coverageLoading.value = false
  }
}

function onRebuildStatusChange(next) {
  rebuildStatusLoaded.value = true
  lastRebuildAt.value = next?.last_completed_at || null
}

async function refreshPage() {
  await loadAll()
  void loadCoverage()
  void rebuildStatus.value?.refresh()
}

function rebuildCdn() {
  if (busy.value) return
  rebuildToday.value = calendarDate()
  rebuildEnd.value = rebuildToday.value
  rebuildStart.value = addCalendarDays(rebuildToday.value, -29)
  rebuildScope.value = 'range'
  rebuildExpanded.value = false
  rebuildError.value = ''
  rebuildDialog.value?.ask({
    title: tr('重新识别 CDN？'),
    confirmText: tr('开始重新识别'),
  })
}

async function submitRebuildCdn() {
  rebuildError.value = ''
  const body = rebuildScope.value === 'all'
    ? { scope: 'all' }
    : {
        scope: 'range',
        start_date: rebuildStart.value,
        end_date: rebuildEnd.value,
        timezone: timeSettings.timezone,
      }
  actionKey.value = 'rebuild-cdn'
  alert.value = null
  try {
    const response = await http.post('/api/cdn/rebuild', body)
    if (response.data?.success !== true) throw new Error()
    if (response.data.data?.queued) {
      notify('success', tr('CDN 重新识别已排队，将在后台执行。'))
    } else {
      notify('info', tr('已有 CDN 重新识别任务正在排队或运行。'))
    }
    void rebuildStatus.value?.trackSubmittedTask()
    return true
  } catch (e) {
    rebuildError.value = errMsg(e)
    return false
  } finally {
    actionKey.value = ''
  }
}

async function backfillWebCdn() {
  if (busy.value || !webBackfillCount.value) return
  const confirmed = await confirmDialog.value?.ask({
    title: tr('补算历史 Web 证据？'),
    message: tr('系统会重新识别已有 Web CDN/WAF 证据且尚无 CDN 结果的当前端点。'),
    confirmText: tr('开始补算'),
  })
  if (!confirmed || busy.value) return

  actionKey.value = 'web-cdn-backfill'
  alert.value = null
  try {
    const { data } = await http.post('/api/cdn/rebuild', { scope: 'web_backfill' })
    if (data?.success !== true) throw new Error()
    if (data.data?.queued) {
      notify('success', tr('历史 Web 证据补算已排队。'))
    } else {
      notify('info', tr('已有 CDN 重新识别任务正在排队或运行。'))
    }
    void rebuildStatus.value?.trackSubmittedTask()
  } catch (e) {
    notify('error', tr('提交历史 Web 证据补算失败'), errMsg(e))
  } finally {
    actionKey.value = ''
  }
}

watch(activeTab, (tab) => {
  if (tab === 'coverage') void loadCoverage()
})

async function refreshFeeds() {
  actionKey.value = 'refresh-feeds'
  alert.value = null
  try {
    const resp = await http.post('/api/cdn/datasets/refresh')
    const reports = Array.isArray(resp.data?.data) ? resp.data.data : []
    const failed = reports.filter(item => item.error)
    const succeeded = reports.length - failed.length
    if (failed.length && succeeded === 0) {
      notify(
        'error',
        tr('官方 IP 段数据集刷新失败'),
        failed.map(item => `${item.source}: ${item.error}`).join('；'),
      )
    } else if (failed.length) {
      notify(
        'warning',
        tr('部分官方源刷新失败（成功 {0}，失败 {1}）', [succeeded, failed.length]),
        failed.map(item => `${item.source}: ${item.error}`).join('；'),
      )
    } else {
      notify('success', tr('已触发官方 IP 段数据集刷新。'))
    }
    await loadAll()
    void rebuildStatus.value?.refresh()
  } catch (e) {
    notify('error', tr('官方 IP 段数据集刷新失败'), errMsg(e))
  } finally {
    actionKey.value = ''
  }
}

async function handleUpload(event) {
  const file = event.target?.files?.[0]
  if (!file) return
  actionKey.value = 'upload-dataset'
  alert.value = null
  try {
    const text = await file.text()
    await http.post('/api/cdn/datasets/upload', text, {
      params: { source: uploadSource.value.trim() || 'custom' },
      headers: { 'Content-Type': 'text/plain' },
    })
    notify('success', tr('数据集已暂存，请确认差异后激活。'))
    await loadAll()
  } catch (e) {
    notify('error', tr('数据集上传失败'), errMsg(e))
  } finally {
    actionKey.value = ''
    if (uploadInput.value) uploadInput.value.value = ''
  }
}

async function datasetAction(ds, action) {
  if (action === 'reject') {
    const ok = await confirmDialog.value?.ask({
      title: tr('拒绝暂存数据集'),
      message: tr('确认拒绝来自 {0} 的暂存数据集（{1} 条）？', [ds.source, ds.entry_count]),
      confirmText: tr('拒绝'),
      danger: true,
    })
    if (!ok) return
  }
  actionKey.value = `dataset-${ds.id}-${action}`
  alert.value = null
  try {
    await http.post(`/api/cdn/datasets/${ds.id}/${action}`)
    notify(
      'success',
      action === 'activate' ? tr('数据集已激活并已排队增量重算。') : tr('数据集已拒绝。'),
    )
    await loadAll()
    if (action === 'activate') void rebuildStatus.value?.refresh()
  } catch (e) {
    notify('error', tr('操作失败'), errMsg(e))
  } finally {
    actionKey.value = ''
  }
}

function resetProviderForm() {
  providerForm.editing = false
  providerForm.builtin = false
  providerForm.id = ''
  providerForm.name = ''
  providerForm.kind = 'cdn'
  providerForm.self_operated = true
  providerForm.enabled = true
}

function editProvider(provider) {
  providerForm.editing = true
  providerForm.builtin = Boolean(provider.builtin)
  providerForm.id = provider.id
  providerForm.name = provider.name
  providerForm.kind = provider.kind
  providerForm.self_operated = Boolean(provider.self_operated)
  providerForm.enabled = Boolean(provider.enabled)
}

async function saveProvider() {
  if (!providerForm.editing && !providerForm.id.trim()) {
    notify('warning', tr('请填写厂商 ID。'))
    return
  }
  if (!providerForm.name.trim()) {
    notify('warning', tr('请填写厂商名称。'))
    return
  }
  actionKey.value = 'save-provider'
  alert.value = null
  try {
    if (providerForm.editing) {
      await http.put(`/api/cdn/providers/${encodeURIComponent(providerForm.id)}`, {
        name: providerForm.name.trim(),
        kind: providerForm.kind,
        self_operated: providerForm.self_operated,
        enabled: providerForm.enabled,
      })
      notify('success', tr('厂商配置已更新。'))
    } else {
      await http.post('/api/cdn/providers', {
        id: providerForm.id.trim().toLowerCase(),
        name: providerForm.name.trim(),
        kind: providerForm.kind,
        self_operated: providerForm.self_operated,
        enabled: providerForm.enabled,
      })
      notify('success', tr('厂商已创建。'))
    }
    resetProviderForm()
    await loadAll()
    void rebuildStatus.value?.refresh()
  } catch (e) {
    notify('error', tr('厂商保存失败'), errMsg(e))
  } finally {
    actionKey.value = ''
  }
}

async function toggleProviderEnabled(provider) {
  actionKey.value = `toggle-provider-${provider.id}`
  alert.value = null
  try {
    await http.put(`/api/cdn/providers/${encodeURIComponent(provider.id)}`, {
      name: provider.name,
      kind: provider.kind,
      self_operated: Boolean(provider.self_operated),
      enabled: !provider.enabled,
    })
    notify('success', provider.enabled ? tr('厂商已停用。') : tr('厂商已启用。'))
    await loadAll()
    void rebuildStatus.value?.refresh()
  } catch (e) {
    notify('error', tr('厂商状态更新失败'), errMsg(e))
  } finally {
    actionKey.value = ''
  }
}

async function removeProvider(provider) {
  const ok = await confirmDialog.value?.ask({
    title: tr('删除自定义厂商'),
    message: tr('确认删除厂商 {0}（{1}）？若仍有关联规则需先清理。', [provider.name, provider.id]),
    confirmText: tr('删除'),
    danger: true,
  })
  if (!ok) return
  actionKey.value = `delete-provider-${provider.id}`
  alert.value = null
  try {
    await http.delete(`/api/cdn/providers/${encodeURIComponent(provider.id)}`)
    if (providerForm.editing && providerForm.id === provider.id) resetProviderForm()
    notify('success', tr('厂商已删除。'))
    await loadAll()
    void rebuildStatus.value?.refresh()
  } catch (e) {
    notify('error', tr('厂商删除失败'), errMsg(e))
  } finally {
    actionKey.value = ''
  }
}

function resetRuleForm() {
  ruleForm.id = null
  ruleForm.provider_id = providers.value[0]?.id || 'cloudflare'
  ruleForm.signal = 'ip_range'
  ruleForm.strength = 'strong'
  ruleForm.dedicated = false
  ruleForm.value = ''
  ruleForm.override_rule_id = ''
  ruleForm.enabled = true
  ruleForm.note = ''
  ruleValueDraft.value = ''
  ruleBatchFailure.value = null
}

function editRule(rule) {
  ruleForm.id = rule.custom_id ?? rule.id
  ruleForm.provider_id = rule.provider_id
  ruleForm.signal = rule.signal
  ruleForm.strength = rule.strength
  ruleForm.dedicated = Boolean(rule.dedicated)
  ruleForm.value = (Array.isArray(rule.values) ? rule.values[0] : rule.value) || ''
  ruleForm.override_rule_id = rule.override_rule_id || ''
  ruleForm.enabled = Boolean(rule.enabled)
  ruleForm.note = rule.note || ''
  ruleValueDraft.value = ''
  ruleBatchFailure.value = null
  ruleEditorOpen.value = true
}

function quickRuleFromCoverage(providerId) {
  resetRuleForm()
  if (providerId && providerMap.value.has(providerId)) {
    ruleForm.provider_id = providerId
  }
  ruleEditorOpen.value = true
  activeTab.value = 'rules'
}

async function saveRule() {
  if (busy.value) return
  const combinedValue = [ruleForm.value, ruleValueDraft.value]
    .map(v => String(v || '').trim())
    .filter(Boolean)
    .join(ruleForm.signal === 'port_profile' ? ',' : '\n')
  const overrideId = ruleForm.override_rule_id.trim() || null
  if (!combinedValue && !overrideId) {
    notify('warning', tr('请填写匹配值或要禁用的内置规则 ID。'))
    return
  }
  actionKey.value = 'save-rule'
  alert.value = null
  ruleBatchFailure.value = null
  const basePayload = {
    provider_id: ruleForm.provider_id,
    signal: ruleForm.signal,
    strength: ruleForm.strength,
    dedicated: ruleForm.dedicated,
    override_rule_id: overrideId,
    enabled: ruleForm.enabled,
    note: ruleForm.note.trim() || null,
  }
  try {
    if (ruleForm.id) {
      const singleVal = ['ip_range', 'asn'].includes(ruleForm.signal)
        ? combinedValue.split(/[\r\n,]+/).map(s => s.trim()).filter(Boolean)[0] || ''
        : combinedValue
      await http.put(`/api/cdn/rules/${ruleForm.id}`, { ...basePayload, value: singleVal })
      notify('success', tr('规则已更新并已排队增量重算。'))
    } else if (['ip_range', 'asn'].includes(ruleForm.signal) && combinedValue) {
      const entries = [...new Set(combinedValue.split(/[\r\n,]+/).map(s => s.trim()).filter(Boolean))]
      let created = 0
      const failed = []
      for (let start = 0; start < entries.length; start += 500) {
        const values = entries.slice(start, start + 500)
        try {
          const response = await http.post('/api/cdn/rules/batch', { ...basePayload, values })
          created += response.data.data.created.length
          failed.push(...response.data.data.failed)
        } catch (e) {
          const message = errMsg(e)
          failed.push(...values.map(value => ({ value, message })))
        }
      }
      if (failed.length) {
        ruleForm.value = failed.map(({ value }) => value).join('\n')
        ruleValueDraft.value = ''
        ruleBatchFailure.value = { created, failed }
        if (created) await loadRules().catch(e => notify('error', tr('CDN 数据加载失败'), errMsg(e)))
        return
      } else if (created > 1) {
        notify('success', tr('已创建 {0} 条规则并已排队增量重算。', [created]))
      } else {
        notify('success', tr('规则已创建并已排队增量重算。'))
      }
    } else {
      await http.post('/api/cdn/rules', { ...basePayload, value: combinedValue })
      notify('success', tr('规则已创建并已排队增量重算。'))
    }
    resetRuleForm()
    ruleEditorOpen.value = false
    await loadRules().catch(e => notify('error', tr('CDN 数据加载失败'), errMsg(e)))
    void rebuildStatus.value?.refresh()
  } catch (e) {
    notify('error', tr('规则保存失败'), errMsg(e))
  } finally {
    actionKey.value = ''
  }
}

async function removeRule(rule) {
  const targetId = rule.custom_id ?? rule.id
  const displayVal = (Array.isArray(rule.values) ? rule.values[0] : rule.value) || rule.override_rule_id || rule.id
  const ok = await confirmDialog.value?.ask({
    title: tr('删除自定义规则'),
    message: tr('确认删除 {0} 的规则（{1}）？删除后将排队增量重算。', [
      providerName(rule.provider_id),
      displayVal,
    ]),
    confirmText: tr('删除'),
    danger: true,
  })
  if (!ok) return
  actionKey.value = `delete-rule-${targetId}`
  alert.value = null
  try {
    await http.delete(`/api/cdn/rules/${targetId}`)
    if (ruleForm.id === targetId) {
      resetRuleForm()
      ruleEditorOpen.value = false
    }
    notify('success', tr('规则已删除并已排队增量重算。'))
    await loadRules().catch(e => notify('error', tr('CDN 数据加载失败'), errMsg(e)))
    void rebuildStatus.value?.refresh()
  } catch (e) {
    notify('error', tr('规则删除失败'), errMsg(e))
  } finally {
    actionKey.value = ''
  }
}

async function saveSettings() {
  actionKey.value = 'save-settings'
  alert.value = null
  try {
    const mergedSubnets = [subnetsText.value, subnetsDraft.value]
      .join('\n')
      .split(/\r?\n|,/)
      .map(s => s.trim())
      .filter(Boolean)
    settings.multi_view_dns.client_subnets = [...new Set(mergedSubnets)]
    await http.put('/api/cdn/settings', settings)
    subnetsText.value = settings.multi_view_dns.client_subnets.join('\n')
    subnetsDraft.value = ''
    notify('success', tr('CDN 识别设置已保存。'))
  } catch (e) {
    notify('error', tr('设置保存失败'), errMsg(e))
  } finally {
    actionKey.value = ''
  }
}

function applyLookupPreset(mode, target, extra = '', headers = '') {
  lookupForm.mode = mode
  lookupForm.target = target
  lookupForm.asn = mode === 'ip' ? extra : ''
  lookupForm.cname = mode === 'domain' ? extra : ''
  lookupForm.headers = headers
  runLookup()
}

async function runLookup() {
  if (!lookupForm.target.trim()) return
  if (busy.value && actionKey.value !== 'lookup') return
  lookupRequest?.abort()
  const request = new AbortController()
  lookupRequest = request
  const { mode, target, asn, cname, headers } = lookupForm
  actionKey.value = 'lookup'
  alert.value = null
  lookupResult.value = null
  lookupFronting.value = ''
  try {
    const params = mode === 'ip'
      ? {
          ip: target.trim(),
          asn: asn.trim() || undefined,
          headers: headers.trim() || undefined,
        }
      : { domain: target.trim(), cname: cname.trim() || undefined }
    const resp = await http.get('/api/cdn/lookup', { params, signal: request.signal })
    if (request.signal.aborted) return
    if (mode === 'ip') {
      lookupResult.value = resp.data?.data || null
    } else {
      lookupResult.value = resp.data?.data?.cdn || null
      lookupFronting.value = resp.data?.data?.cdn_fronting || ''
    }
  } catch (e) {
    if (!request.signal.aborted) notify('error', tr('诊断查询失败'), errMsg(e))
  } finally {
    if (lookupRequest === request) {
      lookupRequest = undefined
      if (actionKey.value === 'lookup') actionKey.value = ''
    }
  }
}

onMounted(refreshPage)
</script>

<template>
  <main class="page-shell space-y-5">
    <header class="flex flex-wrap items-start justify-between gap-3">
      <div>
        <div class="flex flex-wrap items-center gap-2">
          <h1 class="page-title">{{ tr('CDN 识别') }}</h1>
          <CdnRebuildStatus ref="rebuildStatus" @completed="refreshPage" @status-change="onRebuildStatusChange" />
        </div>
        <p class="mt-2 text-sm opacity-65">{{ tr('管理官方 IP 段数据集、自定义规则、扫描策略及在线诊断。') }}</p>
      </div>
      <div class="ml-auto flex flex-wrap items-center justify-end gap-3">
        <span v-if="lastRebuildLabel" class="text-xs text-base-content/50">{{ lastRebuildLabel }}</span>
        <button type="button" class="btn btn-outline btn-sm" :disabled="busy" @click="rebuildCdn">
          <span v-if="actionKey === 'rebuild-cdn'" class="loading loading-spinner loading-xs"></span>
          {{ tr('重新识别') }}
        </button>
        <button type="button" class="btn btn-ghost btn-sm" :disabled="busy" @click="refreshPage">
          <span v-if="loading" class="loading loading-spinner loading-xs"></span>
          {{ loading ? tr('加载中…') : tr('刷新') }}
        </button>
      </div>
    </header>

    <AppAlert v-if="alert" v-bind="alert" :timeout="alert.type === 'error' ? 0 : 7000" @close="alert = null" />

    <div v-if="loading && !initialized" class="flex justify-center p-12" role="status">
      <span class="loading loading-spinner loading-md"></span>
      <span class="sr-only">{{ tr('加载中') }}</span>
    </div>

    <template v-else>
      <!-- Overview Summary Cards -->
      <div class="grid gap-4 md:grid-cols-3">
        <div class="card border border-base-300 bg-base-100 p-4">
          <p class="text-sm opacity-65">{{ tr('内置与扩展厂商') }}</p>
          <div class="mt-2 flex flex-wrap items-center gap-2">
            <span class="text-2xl font-semibold tabular-nums">{{ providers.length }}</span>
            <span class="badge badge-sm badge-soft badge-success">{{ tr('已激活数据集 {0}', [activeDatasetsCount]) }}</span>
            <span v-if="stagedDatasetsCount" class="badge badge-sm badge-soft badge-warning">{{ tr('待确认 {0}', [stagedDatasetsCount]) }}</span>
          </div>
          <p class="mt-2 text-xs opacity-65">
            {{ settings.feeds_enabled ? tr('已开启官方源自动拉取（每 {0} 小时）', [settings.refresh_interval_hours]) : tr('官方源自动拉取未开启，可手动刷新或上传') }}
          </p>
        </div>

        <div class="card border border-base-300 bg-base-100 p-4">
          <p class="text-sm opacity-65">{{ tr('规则') }}</p>
          <div class="mt-2 flex flex-wrap items-center gap-2">
            <span class="text-2xl font-semibold tabular-nums">{{ rules.length }}</span>
            <span class="badge badge-ghost badge-sm whitespace-nowrap">{{ tr('启用 {0} 条', [enabledRulesCount]) }}</span>
            <span v-if="customRulesCount" class="badge badge-info badge-soft badge-sm whitespace-nowrap">{{ tr('自定义 {0} 条', [customRulesCount]) }}</span>
          </div>
          <p class="mt-2 text-xs opacity-65">
            {{ tr('域名策略：{0} · 自动策略：{1}', [settings.scan_policy.domain_scope, settings.scan_policy.automatic]) }}
          </p>
        </div>

        <div class="card border border-base-300 bg-base-100 p-4">
          <p class="text-sm opacity-65">{{ tr('响应证据待验证') }}</p>
          <div v-if="coverage" class="mt-2 flex flex-wrap items-center gap-2">
            <span class="text-2xl font-semibold tabular-nums">{{ conflictCount }}</span>
            <span class="badge badge-sm badge-soft" :class="conflictCount > 0 ? 'badge-warning' : 'badge-success'">
              {{ conflictCount > 0 ? tr('需关注') : tr('暂无待验证记录') }}
            </span>
          </div>
          <div v-if="coverage" class="mt-2 flex items-center justify-between gap-2 text-xs opacity-65">
            <span>{{ tr('待验证 ASN：{0} 个', [responseOnlyAsns.length]) }}</span>
            <button v-if="conflictCount > 0 && activeTab !== 'coverage'" type="button" class="link link-hover" @click="activeTab = 'coverage'">
              {{ tr('查看详情') }}
            </button>
          </div>
          <span v-if="coverageLoading && !coverage" class="mt-2 loading loading-spinner loading-sm" role="status" :aria-label="tr('加载中')"></span>
          <button v-else-if="coverageError && !coverage" type="button" class="link text-sm mt-2" @click="loadCoverage">{{ tr('重试') }}</button>
        </div>
      </div>

      <!-- Tabs -->
      <div role="tablist" class="tabs tabs-border overflow-x-auto flex-nowrap">
        <button type="button" role="tab" class="tab whitespace-nowrap gap-1.5" :aria-selected="activeTab === 'datasets'" :class="{ 'tab-active': activeTab === 'datasets' }" @click="activeTab = 'datasets'">
          {{ tr('数据集') }}
          <span v-if="stagedDatasetsCount" class="badge badge-xs badge-warning">{{ stagedDatasetsCount }}</span>
        </button>
        <button type="button" role="tab" class="tab whitespace-nowrap gap-1.5" :aria-selected="activeTab === 'providers'" :class="{ 'tab-active': activeTab === 'providers' }" @click="activeTab = 'providers'">
          {{ tr('厂商管理') }}
          <span v-if="providers.length" class="badge badge-xs badge-ghost">{{ providers.length }}</span>
        </button>
        <button type="button" role="tab" class="tab whitespace-nowrap gap-1.5" :aria-selected="activeTab === 'rules'" :class="{ 'tab-active': activeTab === 'rules' }" @click="activeTab = 'rules'">
          {{ tr('规则') }}
          <span v-if="rules.length" class="badge badge-xs badge-ghost">{{ rules.length }}</span>
        </button>
        <button type="button" role="tab" class="tab whitespace-nowrap" :aria-selected="activeTab === 'settings'" :class="{ 'tab-active': activeTab === 'settings' }" @click="activeTab = 'settings'">
          {{ tr('扫描策略与设置') }}
        </button>
        <button type="button" role="tab" class="tab whitespace-nowrap gap-1.5" :aria-selected="activeTab === 'coverage'" :class="{ 'tab-active': activeTab === 'coverage' }" @click="activeTab = 'coverage'">
          {{ tr('覆盖缺口') }}
          <span v-if="conflictCount" class="badge badge-xs badge-warning">{{ conflictCount }}</span>
        </button>
        <button type="button" role="tab" class="tab whitespace-nowrap" :aria-selected="activeTab === 'lookup'" :class="{ 'tab-active': activeTab === 'lookup' }" @click="activeTab = 'lookup'">
          {{ tr('在线诊断') }}
        </button>
      </div>

      <!-- Datasets -->
      <section v-if="activeTab === 'datasets'" class="card border border-base-300 bg-base-100 p-4 space-y-4">
        <div class="control-row flex flex-wrap items-end justify-between gap-3">
          <div class="control-row flex flex-wrap items-end gap-2">
            <div class="fieldset min-w-0">
              <label for="cdn-upload-source" class="label text-xs">
                <HelpTooltip :content="tr('标识该数据集的归属来源（如 azure_frontdoor），激活时会替换同一来源的旧数据集。')">{{ tr('上传源标识') }}</HelpTooltip>
              </label>
              <input id="cdn-upload-source" v-model="uploadSource" type="text" class="input input-sm font-mono w-52" placeholder="azure_frontdoor" />
            </div>
            <input ref="uploadInput" type="file" class="hidden" accept=".json,.txt" @change="handleUpload" />
            <button type="button" class="btn btn-outline btn-sm" :disabled="busy" @click="uploadInput?.click()">
              <span v-if="actionKey === 'upload-dataset'" class="loading loading-spinner loading-xs"></span>
              {{ tr('上传数据集') }}
            </button>
          </div>
          <button type="button" class="btn btn-neutral btn-sm" :disabled="busy" @click="refreshFeeds">
            <span v-if="actionKey === 'refresh-feeds'" class="loading loading-spinner loading-xs"></span>
            {{ tr('拉取官方源') }}
          </button>
        </div>
        <p class="text-xs opacity-60">
          {{ tr('支持上传 Azure Service Tags JSON（自动提取 AzureFrontDoor.Frontend）、纯文本 CIDR 列表或规范化规则 JSON（上限 8 MiB）。') }}
        </p>

        <div v-if="datasets.length" class="overflow-x-auto">
          <table class="table table-sm">
            <thead>
              <tr>
                <th>{{ tr('来源') }}</th>
                <th>{{ tr('状态') }}</th>
                <th class="text-right">{{ tr('条目数') }}</th>
                <th><HelpTooltip :content="tr('与当前已激活同源数据集对比的条目数增减与变化比例。')">{{ tr('差异摘要') }}</HelpTooltip></th>
                <th>{{ tr('拉取时间') }}</th>
                <th class="text-right">{{ tr('操作') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="ds in datasets" :key="ds.id">
                <td class="font-mono text-xs">{{ ds.source }}</td>
                <td>
                  <span class="badge badge-sm badge-soft" :class="datasetStatusBadgeClass(ds.status)">
                    {{ datasetStatusLabel(ds.status) }}
                  </span>
                </td>
                <td class="text-right tabular-nums">{{ ds.entry_count }}</td>
                <td class="text-xs">
                  <div class="flex flex-wrap items-center gap-1.5">
                    <span class="font-mono opacity-80">{{ formatDiffSummary(ds.diff_summary).text }}</span>
                    <span v-if="formatDiffSummary(ds.diff_summary).blocked" class="badge badge-xs badge-warning badge-soft">
                      {{ tr('超出波动阈值') }}
                    </span>
                  </div>
                </td>
                <td class="text-xs whitespace-nowrap opacity-80">{{ formatDateTime(ds.fetched_at) }}</td>
                <td class="text-right whitespace-nowrap">
                  <div v-if="ds.status === 'staged'" class="inline-flex gap-1">
                    <button type="button" class="btn btn-xs btn-neutral" :disabled="busy" @click="datasetAction(ds, 'activate')">{{ tr('激活') }}</button>
                    <button type="button" class="btn btn-xs btn-ghost text-error" :disabled="busy" @click="datasetAction(ds, 'reject')">{{ tr('拒绝') }}</button>
                  </div>
                  <span v-else class="text-xs opacity-40">—</span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <EmptyState v-else :title="tr('暂无数据集记录')" :message="tr('点击「拉取官方源」或上传 Azure Service Tags / CIDR 列表。')" />
      </section>

      <!-- Providers -->
      <section v-if="activeTab === 'providers'" class="space-y-4">
        <form class="card border border-base-300 bg-base-100 p-4 space-y-4" @submit.prevent="saveProvider">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h2 class="font-semibold">{{ providerForm.editing ? tr('编辑厂商') : tr('新增自定义厂商') }}</h2>
            <span v-if="providerForm.editing" class="badge badge-sm badge-info badge-soft font-mono">{{ providerForm.id }}</span>
          </div>
          <div class="grid gap-3 sm:grid-cols-3">
            <div class="fieldset min-w-0 py-0">
              <label for="cdn-provider-id" class="label py-1 text-xs">
                <HelpTooltip :content="tr('全局唯一标识，供规则、搜索 DSL（如 cdn.provider=my_cdn）及 API 引用，创建后不可修改。')">{{ tr('厂商 ID') }}</HelpTooltip>
              </label>
              <input id="cdn-provider-id" v-model="providerForm.id" type="text" class="input input-sm font-mono w-full" :disabled="providerForm.editing" placeholder="my_corp_cdn" />
              <p class="label py-0.5 text-xs opacity-60">{{ tr('小写字母、数字、下划线或连字符') }}</p>
            </div>
            <div class="fieldset min-w-0 py-0">
              <label for="cdn-provider-name" class="label py-1 text-xs">{{ tr('厂商名称') }}</label>
              <input id="cdn-provider-name" v-model="providerForm.name" type="text" class="input input-sm w-full" :placeholder="tr('例如：企业自建 CDN')" />
            </div>
            <div class="fieldset min-w-0 py-0">
              <label for="cdn-provider-kind" class="label py-1 text-xs">
                <HelpTooltip :content="tr('决定该厂商是否计入 CDN / 边缘判定；通用云托管仅作参考，不会判为 CDN。')">{{ tr('厂商类型') }}</HelpTooltip>
              </label>
              <select id="cdn-provider-kind" v-model="providerForm.kind" class="select select-sm w-full">
                <option v-for="k in kindOptions" :key="k" :value="k">{{ cdnKindLabel(k) }} ({{ k }})</option>
              </select>
            </div>
          </div>
          <div class="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div class="flex flex-wrap items-center gap-4 text-sm">
              <label class="flex cursor-pointer items-center gap-2">
                <input v-model="providerForm.self_operated" type="checkbox" class="checkbox checkbox-xs" />
                <HelpTooltip :content="tr('标记为本单位自建边缘节点，跳过 CDN 自动降级或跳过策略，并允许参与授权网段关联。')">{{ tr('自建厂商') }}</HelpTooltip>
              </label>
              <label class="flex cursor-pointer items-center gap-2">
                <input v-model="providerForm.enabled" type="checkbox" class="checkbox checkbox-xs" />
                <span>{{ tr('启用') }}</span>
              </label>
            </div>
            <div class="flex items-center gap-2">
              <button v-if="providerForm.editing" type="button" class="btn btn-sm btn-ghost" @click="resetProviderForm">{{ tr('取消') }}</button>
              <button type="submit" class="btn btn-sm btn-neutral" :disabled="busy">
                <span v-if="actionKey === 'save-provider'" class="loading loading-spinner loading-xs"></span>
                {{ tr('保存厂商') }}
              </button>
            </div>
          </div>
        </form>

        <div class="card border border-base-300 bg-base-100 p-4 space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h3 class="text-sm font-semibold">{{ tr('厂商目录') }}</h3>
            <div class="flex flex-wrap items-center gap-2">
              <input v-model="providerQuery" type="text" class="input input-sm w-56 max-w-full" :placeholder="tr('搜索厂商名称或 ID')" />
              <select v-model.number="providerPageSize" class="select select-sm w-28" :aria-label="tr('每页数量')">
                <option :value="10">{{ tr('10 条/页') }}</option>
                <option :value="20">{{ tr('20 条/页') }}</option>
                <option :value="50">{{ tr('50 条/页') }}</option>
              </select>
            </div>
          </div>
          <div v-if="filteredProviders.length" class="space-y-3">
            <div class="overflow-x-auto">
              <table class="table table-sm">
                <thead>
                  <tr>
                    <th>{{ tr('厂商') }}</th>
                    <th>{{ tr('类型') }}</th>
                    <th>{{ tr('属性') }}</th>
                    <th>{{ tr('状态') }}</th>
                    <th class="text-right">{{ tr('操作') }}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="p in paginatedProviders" :key="p.id">
                    <td>
                      <div class="font-medium">{{ p.name }}</div>
                      <div class="font-mono text-xs opacity-55">{{ p.id }}</div>
                    </td>
                    <td><span class="badge badge-sm badge-ghost whitespace-nowrap">{{ cdnKindLabel(p.kind) }}</span></td>
                    <td class="whitespace-nowrap space-x-1">
                      <span class="badge badge-xs badge-soft whitespace-nowrap" :class="p.builtin ? 'badge-neutral' : 'badge-info'">{{ p.builtin ? tr('内置') : tr('自定义') }}</span>
                      <span v-if="p.self_operated" class="badge badge-xs badge-soft badge-accent whitespace-nowrap">{{ tr('自建') }}</span>
                    </td>
                    <td>
                      <span class="badge badge-sm badge-soft whitespace-nowrap" :class="p.enabled ? 'badge-success' : 'badge-ghost'">
                        {{ p.enabled ? tr('已启用') : tr('已停用') }}
                      </span>
                    </td>
                    <td class="text-right whitespace-nowrap">
                      <div class="inline-flex gap-1">
                        <button type="button" class="btn btn-xs btn-ghost" @click="editProvider(p)">{{ tr('编辑') }}</button>
                        <button type="button" class="btn btn-xs btn-ghost" :disabled="busy" @click="toggleProviderEnabled(p)">{{ p.enabled ? tr('停用') : tr('启用') }}</button>
                        <button v-if="!p.builtin" type="button" class="btn btn-xs btn-ghost text-error" :disabled="busy" @click="removeProvider(p)">{{ tr('删除') }}</button>
                      </div>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            <div class="flex flex-wrap items-center justify-between gap-2 border-t border-base-200 pt-3 text-xs opacity-75">
              <span>{{ tr('共 {0} 个厂商 · 第 {1}/{2} 页', [filteredProviders.length, providerPage, providerTotalPages]) }}</span>
              <TablePagination :page="providerPage" :total-pages="providerTotalPages" @change="providerPage = $event" />
            </div>
          </div>
          <EmptyState v-else :title="tr('没有匹配的厂商')" :message="tr('请调整搜索关键字或使用上方表单新增自定义厂商。')" />
        </div>
      </section>

      <!-- Rules (All + Custom) -->
      <section v-if="activeTab === 'rules'" class="space-y-4">
        <form v-if="ruleEditorOpen" class="card border border-base-300 bg-base-100 p-4 space-y-4" @submit.prevent="saveRule">
          <fieldset :disabled="busy" class="min-w-0 space-y-4">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <h2 class="font-semibold">{{ ruleForm.id ? tr('编辑自定义规则') : tr('新增自定义规则') }}</h2>
              <div class="flex items-center gap-2">
                <span v-if="ruleForm.id" class="badge badge-sm badge-info badge-soft">{{ tr('编辑中 #{0}', [ruleForm.id]) }}</span>
                <button type="button" class="btn btn-xs btn-ghost" @click="ruleEditorOpen = false; resetRuleForm()">{{ tr('收起') }}</button>
              </div>
            </div>
            <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div class="fieldset min-w-0 py-0">
                <label for="cdn-rule-provider" class="label py-1 text-xs">{{ tr('厂商') }}</label>
                <select id="cdn-rule-provider" v-model="ruleForm.provider_id" class="select select-sm w-full">
                  <option v-for="p in providers" :key="p.id" :value="p.id">{{ p.name }} ({{ p.id }})</option>
                </select>
              </div>
              <div class="fieldset min-w-0 py-0">
                <label for="cdn-rule-signal" class="label py-1 text-xs">
                  <HelpTooltip :content="tr('证据来源维度：支持 IP 段、ASN、CNAME 后缀、HTTP 头、TLS 证书及端口画像。')">{{ tr('信号') }}</HelpTooltip>
                </label>
                <select id="cdn-rule-signal" v-model="ruleForm.signal" class="select select-sm w-full">
                  <option v-for="sig in signalOptions" :key="sig" :value="sig">{{ cdnSignalLabel(sig) }} ({{ sig }})</option>
                </select>
              </div>
              <div class="fieldset min-w-0 py-0">
                <label for="cdn-rule-strength" class="label py-1 text-xs">
                  <HelpTooltip :content="tr('强 = 60 分、中 = 35 分、弱 = 10 分；同厂商按信号去重累加，≥80 为已确认，50–79 为很可能。')">{{ tr('强度') }}</HelpTooltip>
                </label>
                <select id="cdn-rule-strength" v-model="ruleForm.strength" class="select select-sm w-full">
                  <option value="strong">{{ tr('强') }}</option>
                  <option value="medium">{{ tr('中') }}</option>
                  <option value="weak">{{ tr('弱') }}</option>
                </select>
              </div>
              <div class="fieldset min-w-0 py-0" :class="ruleGroupKind ? 'sm:col-span-2 lg:col-span-4' : ''">
                <label for="cdn-rule-value" class="label py-1 text-xs">
                  <HelpTooltip :content="tr('按信号填写 CIDR、ASN、域名/证书模式或 HTTP 头规则；域名、证书与 HTTP 头支持 * 与 ? 通配符。')">{{ tr('匹配值') }}</HelpTooltip>
                </label>
                <GroupValueInput
                  v-if="ruleGroupKind"
                  v-model="ruleForm.value"
                  v-model:draft="ruleValueDraft"
                  :kind="ruleGroupKind"
                  input-id="cdn-rule-value"
                  :maximum="ruleForm.id && ruleForm.signal !== 'port_profile' ? 1 : 64"
                  :disabled="busy"
                />
                <input v-else id="cdn-rule-value" v-model="ruleForm.value" type="text" class="input input-sm font-mono w-full" :placeholder="ruleValuePlaceholder" />
              </div>
              <p v-if="ruleValueHint" class="text-xs opacity-65 sm:col-span-2 lg:col-span-4">{{ ruleValueHint }}</p>
              <div class="fieldset min-w-0 py-0 sm:col-span-2">
                <label for="cdn-rule-override" class="label py-1 text-xs">
                  <HelpTooltip :content="tr('填写要禁用的内置规则 ID（如 cloudflare-ipv4-official），生效后该内置规则不再参与匹配。')">{{ tr('禁用内置规则 ID（可选）') }}</HelpTooltip>
                </label>
                <input id="cdn-rule-override" v-model="ruleForm.override_rule_id" type="text" class="input input-sm font-mono w-full" placeholder="cloudflare-ipv4-official" />
              </div>
              <div class="fieldset min-w-0 py-0 sm:col-span-2">
                <label for="cdn-rule-note" class="label py-1 text-xs">{{ tr('备注') }}</label>
                <input id="cdn-rule-note" v-model="ruleForm.note" type="text" class="input input-sm w-full" :placeholder="tr('记录规则来源或适用范围')" />
              </div>
            </div>
            <div v-if="ruleBatchFailure" class="alert alert-warning alert-soft flex flex-col items-start gap-1" role="alert">
              <p>{{ ruleBatchFailure.created
                ? tr('已创建 {0} 条规则，{1} 条失败', [ruleBatchFailure.created, ruleBatchFailure.failed.length])
                : tr('规则保存失败') }}</p>
              <ul class="max-h-36 w-full list-disc overflow-auto pl-5 text-xs">
                <li v-for="{ value, message } in ruleBatchFailure.failed" :key="value" class="break-words">
                  <code>{{ value }}</code> · {{ message }}
                </li>
              </ul>
            </div>
            <div class="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div class="flex flex-wrap items-center gap-4 text-sm">
                <label class="flex cursor-pointer items-center gap-2">
                  <input v-model="ruleForm.dedicated" type="checkbox" class="checkbox checkbox-xs" />
                  <HelpTooltip :content="tr('仅对 IP 段生效；勾选后单条规则命中即直接判定为「已确认」（≥80 分）。')">{{ tr('专用网段') }}</HelpTooltip>
                </label>
                <label class="flex cursor-pointer items-center gap-2">
                  <input v-model="ruleForm.enabled" type="checkbox" class="checkbox checkbox-xs" />
                  <span>{{ tr('启用') }}</span>
                </label>
              </div>
              <div class="flex items-center gap-2">
                <button type="button" class="btn btn-sm btn-ghost" @click="ruleEditorOpen = false; resetRuleForm()">{{ tr('取消') }}</button>
                <button type="submit" class="btn btn-sm btn-neutral" :disabled="busy">
                  <span v-if="actionKey === 'save-rule'" class="loading loading-spinner loading-xs"></span>
                  {{ tr('保存规则') }}
                </button>
              </div>
            </div>
          </fieldset>
        </form>

        <div class="card border border-base-300 bg-base-100 p-4 space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex flex-wrap items-center gap-2">
              <input v-model="ruleQuery" type="text" class="input input-sm w-56 max-w-full" :placeholder="tr('搜索规则 ID、厂商或匹配值')" />
              <select v-model="ruleSourceFilter" class="select select-sm w-32" :aria-label="tr('规则来源')">
                <option value="all">{{ tr('全部来源') }}</option>
                <option value="custom">{{ tr('自定义') }}</option>
                <option value="builtin">{{ tr('内置') }}</option>
                <option value="web_detection">{{ tr('Web 检测') }}</option>
                <option value="official_feed">{{ tr('官方源') }}</option>
              </select>
              <select v-model="ruleSignalFilter" class="select select-sm w-36" :aria-label="tr('信号')">
                <option value="all">{{ tr('全部信号') }}</option>
                <option v-for="sig in signalOptions" :key="sig" :value="sig">{{ cdnSignalLabel(sig) }}</option>
              </select>
              <select v-model="ruleProviderFilter" class="select select-sm w-40" :aria-label="tr('厂商')">
                <option value="all">{{ tr('全部厂商') }}</option>
                <option v-for="p in providers" :key="p.id" :value="p.id">{{ p.name }}</option>
              </select>
            </div>
            <div class="flex flex-wrap items-center gap-2">
              <select v-model.number="rulePageSize" class="select select-sm w-28" :aria-label="tr('每页数量')">
                <option :value="10">{{ tr('10 条/页') }}</option>
                <option :value="20">{{ tr('20 条/页') }}</option>
                <option :value="50">{{ tr('50 条/页') }}</option>
              </select>
              <button type="button" class="btn btn-sm btn-neutral" :disabled="busy" @click="openNewRuleForm">{{ tr('新增自定义规则') }}</button>
            </div>
          </div>

          <div v-if="filteredRules.length" class="space-y-3">
            <div class="overflow-x-auto">
              <table class="table table-sm">
                <thead>
                  <tr>
                    <th>{{ tr('规则 / 厂商') }}</th>
                    <th>{{ tr('来源') }}</th>
                    <th>{{ tr('信号') }}</th>
                    <th>{{ tr('强度') }}</th>
                    <th>{{ tr('匹配值') }}</th>
                    <th>{{ tr('状态') }}</th>
                    <th class="text-right">{{ tr('操作') }}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="rule in paginatedRules" :key="`${rule.source}:${rule.id}`">
                    <td>
                      <div class="font-medium">{{ providerName(rule.provider_id) }}</div>
                      <div class="font-mono text-xs opacity-55">{{ rule.id }}</div>
                    </td>
                    <td>
                      <span class="badge badge-xs badge-soft whitespace-nowrap" :class="ruleSourceBadgeClass(rule.source)">
                        {{ ruleSourceLabel(rule.source) }}
                      </span>
                    </td>
                    <td class="whitespace-nowrap">
                      <span>{{ cdnSignalLabel(rule.signal) }}</span>
                      <span v-if="rule.dedicated" class="badge badge-xs badge-soft badge-info ml-1 whitespace-nowrap">{{ tr('专用') }}</span>
                    </td>
                    <td class="whitespace-nowrap">{{ cdnStrengthLabel(rule.strength) }}</td>
                    <td class="max-w-xs">
                      <div class="truncate font-mono text-xs" :title="(rule.values || []).slice(0, 5).join(', ')">
                        {{ (rule.values || [])[0] || (rule.override_rule_id ? tr('禁用：{0}', [rule.override_rule_id]) : '—') }}
                      </div>
                      <div class="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs opacity-60">
                        <span v-if="rule.value_count > 1" class="badge badge-xs badge-ghost whitespace-nowrap">{{ tr('共 {0} 项', [rule.value_count]) }}</span>
                        <span v-if="rule.note" class="truncate max-w-52" :title="rule.note">{{ rule.note }}</span>
                      </div>
                    </td>
                    <td>
                      <span class="badge badge-sm badge-soft whitespace-nowrap" :class="rule.disabled_by_override ? 'badge-warning' : rule.enabled ? 'badge-success' : 'badge-ghost'">
                        {{ rule.disabled_by_override ? tr('已覆盖禁用') : rule.enabled ? tr('已启用') : tr('已停用') }}
                      </span>
                    </td>
                    <td class="text-right whitespace-nowrap">
                      <div class="inline-flex gap-1">
                        <button type="button" class="btn btn-xs btn-ghost" @click="openRuleDetail(rule)">{{ tr('查看') }}</button>
                        <template v-if="rule.source === 'custom'">
                          <button type="button" class="btn btn-xs btn-ghost" :disabled="busy" @click="editRule(rule)">{{ tr('编辑') }}</button>
                          <button type="button" class="btn btn-xs btn-ghost text-error" :disabled="busy" @click="removeRule(rule)">{{ tr('删除') }}</button>
                        </template>
                        <button v-else-if="rule.source === 'builtin' && !rule.disabled_by_override" type="button" class="btn btn-xs btn-ghost" :disabled="busy" @click="disableBuiltinRule(rule)">
                          {{ tr('覆盖禁用') }}
                        </button>
                      </div>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            <div class="flex flex-wrap items-center justify-between gap-2 border-t border-base-200 pt-3 text-xs opacity-75">
              <span>{{ tr('共 {0} 条规则 · 第 {1}/{2} 页', [filteredRules.length, rulePage, ruleTotalPages]) }}</span>
              <TablePagination :page="rulePage" :total-pages="ruleTotalPages" @change="rulePage = $event" />
            </div>
          </div>
          <EmptyState v-else :title="tr('没有匹配的规则')" :message="tr('请调整筛选条件，或点击「新增自定义规则」补充自有网段、请求头或覆盖规则。')" />
        </div>
      </section>

      <!-- Settings -->
      <form v-if="activeTab === 'settings'" class="card border border-base-300 bg-base-100 p-4 space-y-5" @submit.prevent="saveSettings">
        <fieldset class="fieldset rounded-box border border-base-300 p-4 space-y-3">
          <legend class="fieldset-legend">{{ tr('官方数据集同步') }}</legend>
          <div class="grid gap-4 sm:grid-cols-2">
            <label class="flex cursor-pointer items-center gap-3">
              <input v-model="settings.feeds_enabled" type="checkbox" class="toggle toggle-sm" />
              <HelpTooltip :content="tr('开启后由服务端定时经全局出站代理拉取 Cloudflare、AWS CloudFront、Fastly 与 Google Edge 官方 IP 段。')">{{ tr('启用官方 IP 段自动拉取') }}</HelpTooltip>
            </label>
            <label class="flex cursor-pointer items-center gap-3">
              <input v-model="settings.auto_activate" type="checkbox" class="toggle toggle-sm" />
              <HelpTooltip :content="tr('新拉取的数据集条目数波动不超过最大变化比例时自动激活；超限时仅暂存等待人工确认。')">{{ tr('波动阈值内自动激活') }}</HelpTooltip>
            </label>
            <div class="fieldset min-w-0 py-0">
              <label for="cdn-refresh-interval" class="label py-1 text-xs">
                <HelpTooltip :content="tr('后台自动拉取官方 IP 段源的时间间隔。')">{{ tr('刷新周期（小时）') }}</HelpTooltip>
              </label>
              <input id="cdn-refresh-interval" v-model.number="settings.refresh_interval_hours" type="number" min="1" max="720" class="input input-sm w-full" />
              <p class="label py-0.5 text-xs opacity-60">{{ tr('范围 1–720 小时，默认 24 小时') }}</p>
            </div>
            <div class="fieldset min-w-0 py-0">
              <label for="cdn-max-change-ratio" class="label py-1 text-xs">
                <HelpTooltip :content="tr('允许自动激活的最大条目变化幅度（如 0.5 表示 ±50%），防止上游异常截断导致误覆盖。')">{{ tr('自动激活最大变化比例（0-1）') }}</HelpTooltip>
              </label>
              <input id="cdn-max-change-ratio" v-model.number="settings.max_change_ratio" type="number" step="0.05" min="0" max="1" class="input input-sm w-full" />
              <p class="label py-0.5 text-xs opacity-60">{{ tr('超过阈值时仅暂存，需人工确认后激活') }}</p>
            </div>
          </div>
        </fieldset>

        <fieldset class="fieldset rounded-box border border-base-300 p-4 space-y-3">
          <legend class="fieldset-legend">
            <HelpTooltip :content="tr('控制不同任务来源命中非自建 CDN 专用 IP 时的扫描行为：正常扫描（按任务原配置）、仅扫 Web 端口或跳过。')">{{ tr('扫描调度策略') }}</HelpTooltip>
          </legend>
          <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div v-for="item in scanPolicyItems" :key="item.key" class="fieldset min-w-0 py-0">
              <label :for="`cdn-policy-${item.key}`" class="label py-1 text-xs">{{ item.label }}</label>
              <select :id="`cdn-policy-${item.key}`" v-model="settings.scan_policy[item.key]" class="select select-sm w-full">
                <option value="full">{{ scanPolicyLabel('full') }}</option>
                <option value="web_ports">{{ scanPolicyLabel('web_ports') }}</option>
                <option value="skip">{{ scanPolicyLabel('skip') }}</option>
              </select>
              <p class="label py-0.5 text-xs opacity-60 whitespace-normal">{{ item.hint }}</p>
            </div>
          </div>
        </fieldset>

        <fieldset class="fieldset rounded-box border border-base-300 p-4 space-y-3">
          <legend class="fieldset-legend">{{ tr('多视角 DNS 探测（ECS）') }}</legend>
          <div class="alert alert-info alert-soft py-2 text-xs">
            <span>{{ tr('启用后，服务端将按预算为疑似 CDN 或多 A 记录域名调度多解析器 × ECS 子网的 dns_cdn_probe 探测任务，并结合多地解析离散度补强域名 CDN 判定。') }}</span>
          </div>
          <div class="alert alert-warning alert-soft py-2 text-xs">
            <span>{{ tr('提示：EDNS Client Subnet（ECS）可能会被部分公共 DNS（如 1.1.1.1）出于隐私策略过滤或不转发，导致不同子网返回相同节点；建议优先配置支持 ECS 的递归 DNS（如 8.8.8.8、114.114.114.114 等）。') }}</span>
          </div>
          <div class="grid gap-4 md:grid-cols-2">
            <div class="fieldset min-w-0 py-0">
              <label for="cdn-ecs-subnets" class="label py-1 text-xs">
                <HelpTooltip :content="tr('EDNS Client Subnet 查询使用的公网子网（CIDR，IPv4 不超过 /24，IPv6 不超过 /64，最多 8 个），用于从不同地域视角检测解析地址离散度。')">{{ tr('ECS 子网列表（最多 8 个）') }}</HelpTooltip>
              </label>
              <GroupValueInput
                v-model="subnetsText"
                v-model:draft="subnetsDraft"
                kind="ip"
                input-id="cdn-ecs-subnets"
                :maximum="8"
                :disabled="busy"
              />
            </div>
            <div class="space-y-3">
              <label class="flex cursor-pointer items-center gap-3 pt-1">
                <input v-model="settings.multi_view_dns.enabled" type="checkbox" class="toggle toggle-sm" />
                <span class="text-sm">{{ tr('启用多视角 DNS 探测') }}</span>
              </label>
              <div class="fieldset min-w-0 py-0">
                <label for="cdn-max-active-tasks" class="label py-1 text-xs">
                  <HelpTooltip :content="tr('全系统同时运行的 P2 多视角 DNS 探测任务数量上限。')">{{ tr('全局并发任务上限') }}</HelpTooltip>
                </label>
                <input id="cdn-max-active-tasks" v-model.number="settings.multi_view_dns.max_active_tasks" type="number" min="1" max="200" class="input input-sm w-full" />
              </div>
              <div class="fieldset min-w-0 py-0">
                <label for="cdn-max-domains-per-task" class="label py-1 text-xs">
                  <HelpTooltip :content="tr('单个多视角 DNS 探测任务最多包含的域名数量。')">{{ tr('单任务域名上限') }}</HelpTooltip>
                </label>
                <input id="cdn-max-domains-per-task" v-model.number="settings.multi_view_dns.max_domains_per_task" type="number" min="1" max="10000" class="input input-sm w-full" />
              </div>
            </div>
          </div>
        </fieldset>

        <div class="flex justify-end">
          <button type="submit" class="btn btn-neutral btn-sm" :disabled="busy">
            <span v-if="actionKey === 'save-settings'" class="loading loading-spinner loading-xs"></span>
            {{ tr('保存设置') }}
          </button>
        </div>
      </form>

      <!-- Coverage -->
      <section v-if="activeTab === 'coverage'" class="card border border-base-300 bg-base-100 p-4 space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 class="font-semibold">{{ tr('响应证据待验证') }}</h2>
            <p class="mt-1 text-xs opacity-60">{{ tr('这些端点的 CDN 判定来自 HTTP 响应，尚缺 IP 网段、ASN 或 CNAME 佐证。') }}</p>
          </div>
          <span v-if="coverage" class="badge badge-soft" :class="conflictCount > 0 ? 'badge-warning' : 'badge-success'">
            {{ tr('待验证端点：{0}', [conflictCount]) }}
          </span>
        </div>
        <div v-if="coverageLoading" role="status" class="flex justify-center p-4">
          <span class="loading loading-spinner loading-sm"></span>
          <span class="sr-only">{{ tr('加载中') }}</span>
        </div>
        <div v-else-if="coverageError" class="alert alert-error alert-soft text-sm" role="alert">
          <span>{{ coverageError }}</span>
          <button type="button" class="btn btn-sm" @click="loadCoverage">{{ tr('重试') }}</button>
        </div>
        <template v-else-if="coverage">
          <div v-if="coverage.web_backfill_candidates != null" class="flex flex-wrap items-center justify-between gap-2 rounded-box border border-base-300 p-3">
            <p class="text-sm">{{ tr('已有 Web 证据且尚无 CDN 结果的端点：{0}', [webBackfillCount]) }}</p>
            <button type="button" class="btn btn-outline btn-sm" :disabled="busy || !webBackfillCount" @click="backfillWebCdn">
              <span v-if="actionKey === 'web-cdn-backfill'" class="loading loading-spinner loading-xs"></span>
              {{ tr('补算历史 Web 证据') }}
            </button>
          </div>
          <p v-if="coverage.distinct_ips != null" class="text-xs opacity-65">{{ tr('待验证记录涉及约 {0} 个不同 IP。', [coverage.distinct_ips]) }}</p>
          <div class="grid gap-4 md:grid-cols-2">
            <div class="rounded-box border border-base-300 p-3">
              <h3 class="mb-2 text-sm font-medium">{{ tr('按厂商') }}</h3>
              <div class="overflow-x-auto">
                <table class="table table-xs">
                  <thead>
                    <tr>
                      <th>{{ tr('厂商') }}</th>
                      <th class="text-right">{{ tr('端点数') }}</th>
                      <th class="text-right">{{ tr('不同 IP（约）') }}</th>
                      <th class="text-right">{{ tr('操作') }}</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr v-for="b in coverage.conflicts || []" :key="b.key">
                      <td>
                        <span class="font-medium">{{ providerName(b.key) }}</span>
                        <span v-if="providerName(b.key) !== b.key" class="ml-1 font-mono text-xs opacity-55">({{ b.key }})</span>
                      </td>
                      <td class="text-right tabular-nums">{{ b.doc_count }}</td>
                      <td class="text-right tabular-nums">{{ b.distinct_ips?.value ?? '—' }}</td>
                      <td class="text-right">
                        <button type="button" class="btn btn-xs btn-ghost" :disabled="busy" @click="quickRuleFromCoverage(b.key)">{{ tr('补规则') }}</button>
                      </td>
                    </tr>
                    <tr v-if="!(coverage.conflicts || []).length">
                      <td colspan="4" class="py-6 text-center text-xs opacity-60">{{ tr('暂无待验证记录') }}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>

            <div class="rounded-box border border-base-300 p-3">
              <h3 class="mb-2 text-sm font-medium">{{ tr('按 ASN') }}</h3>
              <div class="overflow-x-auto">
                <table class="table table-xs">
                  <thead>
                    <tr>
                      <th>ASN</th>
                      <th class="text-right">{{ tr('端点数') }}</th>
                      <th class="text-right">{{ tr('不同 IP（约）') }}</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr v-for="b in responseOnlyAsns" :key="b.key">
                      <td class="font-mono">{{ b.key }}</td>
                      <td class="text-right tabular-nums">{{ b.doc_count }}</td>
                      <td class="text-right tabular-nums">{{ b.distinct_ips?.value ?? '—' }}</td>
                    </tr>
                    <tr v-if="!responseOnlyAsns.length">
                      <td colspan="3" class="py-6 text-center text-xs opacity-60">{{ tr('暂无待验证 ASN') }}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </template>
      </section>

      <!-- Lookup -->
      <section v-if="activeTab === 'lookup'" class="space-y-4">
        <form class="card border border-base-300 bg-base-100 p-4 space-y-3" @submit.prevent="runLookup">
          <div class="control-row grid gap-3 sm:grid-cols-2 lg:grid-cols-4 items-end">
            <div class="fieldset min-w-0">
              <label for="cdn-lookup-mode" class="label text-xs">{{ tr('查询类型') }}</label>
              <select id="cdn-lookup-mode" v-model="lookupForm.mode" class="select select-sm w-full">
                <option value="ip">IP</option>
                <option value="domain">{{ tr('域名') }}</option>
              </select>
            </div>
            <div class="fieldset min-w-0">
              <label for="cdn-lookup-target" class="label text-xs">{{ lookupForm.mode === 'ip' ? 'IP' : tr('域名') }}</label>
              <input id="cdn-lookup-target" v-model="lookupForm.target" type="text" class="input input-sm font-mono w-full" :placeholder="lookupForm.mode === 'ip' ? '104.16.132.229' : 'www.example.com'" />
            </div>
            <div v-if="lookupForm.mode === 'ip'" class="fieldset min-w-0">
              <label for="cdn-lookup-asn" class="label text-xs">
                <HelpTooltip :content="tr('可选填目标 IP 所属自治系统号（如 AS13335），用于模拟 MaxMind ASN 证据。')">ASN ({{ tr('可选') }})</HelpTooltip>
              </label>
              <input id="cdn-lookup-asn" v-model="lookupForm.asn" type="text" class="input input-sm font-mono w-full" placeholder="AS13335" />
            </div>
            <div v-else class="fieldset min-w-0">
              <label for="cdn-lookup-cname" class="label text-xs">
                <HelpTooltip :content="tr('可选填域名的 CNAME 链路（多个以英文逗号分隔），用于模拟 CNAME 后缀匹配。')">CNAME ({{ tr('可选') }})</HelpTooltip>
              </label>
              <input id="cdn-lookup-cname" v-model="lookupForm.cname" type="text" class="input input-sm font-mono w-full" placeholder="a.cloudfront.net" />
            </div>
            <div class="flex items-end">
              <button type="submit" class="btn btn-neutral btn-sm w-full sm:w-auto" :disabled="busy || !lookupForm.target.trim()">
                <span v-if="actionKey === 'lookup'" class="loading loading-spinner loading-xs"></span>
                {{ tr('执行诊断') }}
              </button>
            </div>
          </div>
          <div v-if="lookupForm.mode === 'ip'" class="fieldset min-w-0 py-0">
            <label for="cdn-lookup-headers" class="label py-1 text-xs">
              <HelpTooltip :content="tr('可选填实测 HTTP 头（每行一条 Name: Value），用于即时验证自定义 header 通配符规则。')">{{ tr('HTTP 请求头/响应头（可选，每行一条 Name: Value）') }}</HelpTooltip>
            </label>
            <textarea id="cdn-lookup-headers" v-model="lookupForm.headers" rows="2" class="textarea textarea-sm w-full font-mono text-xs" spellcheck="false" placeholder="server: cloudflare&#10;x-mycdn-node: edge-01"></textarea>
          </div>
          <div class="flex flex-wrap items-center gap-2 text-xs opacity-70">
            <span>{{ tr('示例：') }}</span>
            <button type="button" class="badge badge-outline badge-sm cursor-pointer font-mono hover:badge-neutral" @click="applyLookupPreset('ip', '104.16.132.229', 'AS13335')">
              104.16.132.229 (AS13335)
            </button>
            <button type="button" class="badge badge-outline badge-sm cursor-pointer font-mono hover:badge-neutral" @click="applyLookupPreset('domain', 'www.example.com', 'd111111abcdef8.cloudfront.net')">
              www.example.com → cloudfront.net
            </button>
          </div>
        </form>

        <div v-if="lookupResult" class="space-y-3">
          <div v-if="lookupFronting && cdnFrontingLabel(lookupFronting)" class="alert alert-info alert-soft py-2 text-xs">
            <span>{{ tr('域名 CDN 接入度：') }}<strong>{{ cdnFrontingLabel(lookupFronting) }}</strong></span>
          </div>
          <CdnDetailCard :cdn="lookupResult" :title="tr('诊断结果')" />
        </div>
        <EmptyState v-else :title="tr('输入 IP 或域名开始实时诊断')" :message="tr('诊断仅使用当前内存规则快照进行实时判定，不会写入数据库或索引。')" />
      </section>
    </template>

    <dialog ref="ruleDetailDialog" class="modal" @cancel.prevent="closeRuleDetail">
      <div v-if="viewingRule" class="modal-box w-[calc(100vw-2rem)] max-w-2xl space-y-4">
        <div class="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 class="text-lg font-semibold">{{ tr('规则详情') }}</h3>
            <p class="mt-0.5 font-mono text-xs opacity-65">{{ viewingRule.id }}</p>
          </div>
          <div class="flex flex-wrap items-center gap-1.5">
            <span class="badge badge-sm badge-soft whitespace-nowrap" :class="ruleSourceBadgeClass(viewingRule.source)">
              {{ ruleSourceLabel(viewingRule.source) }}
            </span>
            <span class="badge badge-sm badge-soft whitespace-nowrap" :class="viewingRule.disabled_by_override ? 'badge-warning' : viewingRule.enabled ? 'badge-success' : 'badge-ghost'">
              {{ viewingRule.disabled_by_override ? tr('已覆盖禁用') : viewingRule.enabled ? tr('已启用') : tr('已停用') }}
            </span>
          </div>
        </div>

        <dl class="grid grid-cols-2 gap-3 rounded-box border border-base-300 bg-base-200/40 p-3 text-xs sm:grid-cols-3">
          <div>
            <dt class="opacity-60">{{ tr('厂商') }}</dt>
            <dd class="mt-0.5 font-medium">{{ providerName(viewingRule.provider_id) }} <span class="font-mono opacity-60">({{ viewingRule.provider_id }})</span></dd>
          </div>
          <div>
            <dt class="opacity-60">{{ tr('厂商类型') }}</dt>
            <dd class="mt-0.5">{{ cdnKindLabel(viewingRule.kind) }}</dd>
          </div>
          <div>
            <dt class="opacity-60">{{ tr('信号') }}</dt>
            <dd class="mt-0.5">{{ cdnSignalLabel(viewingRule.signal) }} <span class="font-mono opacity-60">({{ viewingRule.signal }})</span></dd>
          </div>
          <div>
            <dt class="opacity-60">{{ tr('强度') }}</dt>
            <dd class="mt-0.5">{{ cdnStrengthLabel(viewingRule.strength) }}</dd>
          </div>
          <div>
            <dt class="opacity-60">{{ tr('专用网段') }}</dt>
            <dd class="mt-0.5">{{ viewingRule.dedicated ? tr('是') : tr('否') }}</dd>
          </div>
          <div v-if="viewingRule.override_rule_id">
            <dt class="opacity-60">{{ tr('覆盖规则') }}</dt>
            <dd class="mt-0.5 font-mono">{{ viewingRule.override_rule_id }}</dd>
          </div>
          <div v-if="viewingRule.note" class="col-span-2 sm:col-span-3">
            <dt class="opacity-60">{{ tr('备注') }}</dt>
            <dd class="mt-0.5 break-words">{{ viewingRule.note }}</dd>
          </div>
        </dl>

        <div class="space-y-2">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <span class="text-sm font-medium">{{ tr('匹配值列表（共 {0} 项）', [viewingRule.value_count || 0]) }}</span>
            <input v-if="(viewingRule.values || []).length > 8" v-model="viewingValueQuery" type="text" class="input input-xs w-52 font-mono" :placeholder="tr('筛选匹配值')" />
          </div>
          <div v-if="filteredViewingValues.length" class="max-h-72 overflow-y-auto rounded-box border border-base-300 bg-base-200/30 p-2">
            <ul class="space-y-1 font-mono text-xs">
              <li v-for="(val, idx) in filteredViewingValues" :key="idx" class="rounded px-2 py-1 hover:bg-base-200 break-all">{{ val }}</li>
            </ul>
          </div>
          <p v-else class="text-xs opacity-60">{{ tr('无匹配值条目（可能为纯禁用覆盖规则）。') }}</p>
        </div>

        <div class="modal-action">
          <button type="button" class="btn btn-sm btn-ghost" @click="closeRuleDetail">{{ tr('关闭') }}</button>
        </div>
      </div>
      <form method="dialog" class="modal-backdrop">
        <button type="button" @click="closeRuleDetail">{{ tr('关闭') }}</button>
      </form>
    </dialog>

    <ConfirmDialog ref="confirmDialog" />
    <ConfirmDialog ref="rebuildDialog" :submit="submitRebuildCdn" :confirm-disabled="rebuildScope === 'range' && !rebuildRange">
      <template #message="{ pending: submitting }">
        <div class="mt-3 space-y-3 text-sm">
          <p>{{ tr('重算范围') }} <strong class="break-words font-bold">{{ rebuildScopeLabel }}</strong></p>
          <p class="text-base-content/70">{{ tr('系统会使用当前生效的规则和已保存的数据，在后台分批重新识别所选时间范围内的当前端点与域名资产（日期范围包含起止两天）。识别结果会逐批更新，全部重算可能耗时较长并增加 Elasticsearch 负载。多视角 DNS 证据由后续探测补充。') }}</p>
          <div class="flex justify-end">
            <button
              type="button"
              class="btn btn-link btn-sm px-0"
              :aria-expanded="rebuildExpanded"
              aria-controls="cdn-rebuild-dates"
              :disabled="submitting"
              @click="rebuildExpanded = !rebuildExpanded"
            >
              {{ rebuildExpanded ? tr('收起时间选择') : tr('调整重算时间') }}
            </button>
          </div>
          <div v-show="rebuildExpanded" id="cdn-rebuild-dates" class="space-y-2">
            <fieldset class="fieldset min-w-0">
              <legend class="fieldset-legend"><label for="cdn-rebuild-scope">{{ tr('重算范围') }}</label></legend>
              <select id="cdn-rebuild-scope" v-model="rebuildScope" class="select select-bordered w-full" :disabled="submitting">
                <option value="range">{{ tr('日期范围') }}</option>
                <option value="all">{{ tr('全部数据') }}</option>
              </select>
            </fieldset>
            <div v-if="rebuildScope === 'range'" class="grid gap-3 sm:grid-cols-2">
              <fieldset class="fieldset min-w-0">
                <legend class="fieldset-legend"><label for="cdn-rebuild-start">{{ tr('开始日期') }}</label></legend>
                <input id="cdn-rebuild-start" v-model="rebuildStart" type="date" min="0001-01-01" :max="rebuildEnd || rebuildToday" class="input input-bordered w-full" :disabled="submitting" />
              </fieldset>
              <fieldset class="fieldset min-w-0">
                <legend class="fieldset-legend"><label for="cdn-rebuild-end">{{ tr('结束日期（含当天）') }}</label></legend>
                <input id="cdn-rebuild-end" v-model="rebuildEnd" type="date" :min="rebuildStart || '0001-01-01'" :max="rebuildToday" class="input input-bordered w-full" :disabled="submitting" />
              </fieldset>
            </div>
          </div>
          <p v-if="rebuildError" role="alert" class="text-error">{{ rebuildError }}</p>
        </div>
      </template>
    </ConfirmDialog>
  </main>
</template>
