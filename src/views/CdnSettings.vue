<script setup>
import { onMounted, reactive, ref } from 'vue'
import { tr } from '@/i18n/index.js'
import { formatDateTime } from '@/i18n/time.js'
import http from '@/utils/http'
import CdnDetailCard from '@/components/CdnDetailCard.vue'
import EmptyState from '@/components/EmptyState.vue'
import { cdnSignalLabel, cdnStrengthLabel } from '@/utils/cdn.js'

const activeTab = ref('datasets')
const busy = ref(false)
const error = ref('')
const notice = ref('')

const providers = ref([])
const datasets = ref([])
const rules = ref([])
const coverage = ref({ total_conflicts: 0, conflicts: [], uncovered_asns: [] })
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

const uploadSource = ref('azure_frontdoor')
const uploadInput = ref(null)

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

const lookupForm = reactive({ mode: 'ip', target: '', asn: '', cname: '' })
const lookupResult = ref(null)

function errMsg(e) {
  return e?.response?.data?.message || e?.message || tr('请求失败')
}

async function loadAll() {
  busy.value = true
  error.value = ''
  try {
    const [p, d, r, s, c] = await Promise.all([
      http.get('/api/cdn/providers'),
      http.get('/api/cdn/datasets'),
      http.get('/api/cdn/rules'),
      http.get('/api/cdn/settings'),
      http.get('/api/cdn/coverage'),
    ])
    providers.value = p.data?.data || []
    datasets.value = d.data?.data || []
    rules.value = r.data?.data || []
    if (s.data?.data) {
      Object.assign(settings, s.data.data)
      if (s.data.data.scan_policy) Object.assign(settings.scan_policy, s.data.data.scan_policy)
      if (s.data.data.multi_view_dns) {
        Object.assign(settings.multi_view_dns, s.data.data.multi_view_dns)
        subnetsText.value = (settings.multi_view_dns.client_subnets || []).join('\n')
      }
    }
    if (c.data?.data) coverage.value = c.data.data
  } catch (e) {
    error.value = errMsg(e)
  } finally {
    busy.value = false
  }
}

async function refreshFeeds() {
  busy.value = true
  error.value = ''
  notice.value = ''
  try {
    await http.post('/api/cdn/datasets/refresh')
    notice.value = tr('已触发官方 IP 段数据集刷新。')
    await loadAll()
  } catch (e) {
    error.value = errMsg(e)
  } finally {
    busy.value = false
  }
}

async function handleUpload(event) {
  const file = event.target?.files?.[0]
  if (!file) return
  busy.value = true
  error.value = ''
  notice.value = ''
  try {
    const text = await file.text()
    await http.post('/api/cdn/datasets/upload', text, {
      params: { source: uploadSource.value.trim() || 'custom' },
      headers: { 'Content-Type': 'text/plain' },
    })
    notice.value = tr('数据集已暂存，请确认差异后激活。')
    await loadAll()
  } catch (e) {
    error.value = errMsg(e)
  } finally {
    busy.value = false
    if (uploadInput.value) uploadInput.value.value = ''
  }
}

async function datasetAction(id, action) {
  busy.value = true
  error.value = ''
  notice.value = ''
  try {
    await http.post(`/api/cdn/datasets/${id}/${action}`)
    notice.value = action === 'activate' ? tr('数据集已激活并已排队增量重算。') : tr('数据集已拒绝。')
    await loadAll()
  } catch (e) {
    error.value = errMsg(e)
  } finally {
    busy.value = false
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
}

function editRule(rule) {
  ruleForm.id = rule.id
  ruleForm.provider_id = rule.provider_id
  ruleForm.signal = rule.signal
  ruleForm.strength = rule.strength
  ruleForm.dedicated = Boolean(rule.dedicated)
  ruleForm.value = rule.value || ''
  ruleForm.override_rule_id = rule.override_rule_id || ''
  ruleForm.enabled = Boolean(rule.enabled)
  ruleForm.note = rule.note || ''
}

function quickRuleFromCoverage(providerId, asn) {
  resetRuleForm()
  if (providerId) ruleForm.provider_id = providerId
  if (asn) {
    ruleForm.signal = 'asn'
    ruleForm.value = String(asn)
  }
  activeTab.value = 'rules'
}

async function saveRule() {
  busy.value = true
  error.value = ''
  notice.value = ''
  const payload = {
    provider_id: ruleForm.provider_id,
    signal: ruleForm.signal,
    strength: ruleForm.strength,
    dedicated: ruleForm.dedicated,
    value: ruleForm.value.trim(),
    override_rule_id: ruleForm.override_rule_id.trim() || null,
    enabled: ruleForm.enabled,
    note: ruleForm.note.trim() || null,
  }
  try {
    if (ruleForm.id) {
      await http.put(`/api/cdn/rules/${ruleForm.id}`, payload)
      notice.value = tr('规则已更新并已排队增量重算。')
    } else {
      await http.post('/api/cdn/rules', payload)
      notice.value = tr('规则已创建并已排队增量重算。')
    }
    resetRuleForm()
    await loadAll()
  } catch (e) {
    error.value = errMsg(e)
  } finally {
    busy.value = false
  }
}

async function removeRule(id) {
  busy.value = true
  error.value = ''
  notice.value = ''
  try {
    await http.delete(`/api/cdn/rules/${id}`)
    notice.value = tr('规则已删除并已排队增量重算。')
    await loadAll()
  } catch (e) {
    error.value = errMsg(e)
  } finally {
    busy.value = false
  }
}

async function saveSettings() {
  busy.value = true
  error.value = ''
  notice.value = ''
  try {
    settings.multi_view_dns.client_subnets = subnetsText.value
      .split(/\r?\n|,/)
      .map(s => s.trim())
      .filter(Boolean)
    await http.put('/api/cdn/settings', settings)
    notice.value = tr('CDN 识别设置已保存。')
  } catch (e) {
    error.value = errMsg(e)
  } finally {
    busy.value = false
  }
}

async function runLookup() {
  busy.value = true
  error.value = ''
  lookupResult.value = null
  try {
    const params = lookupForm.mode === 'ip'
      ? { ip: lookupForm.target.trim(), asn: lookupForm.asn.trim() || undefined }
      : { domain: lookupForm.target.trim(), cname: lookupForm.cname.trim() || undefined }
    const resp = await http.get('/api/cdn/lookup', { params })
    lookupResult.value = lookupForm.mode === 'ip' ? resp.data?.data : resp.data?.data?.cdn
  } catch (e) {
    error.value = errMsg(e)
  } finally {
    busy.value = false
  }
}

onMounted(loadAll)
</script>

<template>
  <main class="mx-auto max-w-6xl space-y-5 p-4 md:p-6">
    <header class="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h1 class="text-2xl font-bold">{{ tr('CDN 识别') }}</h1>
        <p class="mt-1 text-sm opacity-70">{{ tr('管理官方 IP 段数据集、自定义规则、扫描策略及在线诊断。') }}</p>
      </div>
      <button type="button" class="btn btn-sm" :disabled="busy" @click="loadAll">{{ tr('刷新') }}</button>
    </header>

    <div v-if="error" class="alert alert-error text-sm" role="alert">{{ error }}</div>
    <div v-if="notice" class="alert alert-success text-sm" role="status">{{ notice }}</div>

    <div role="tablist" class="tabs tabs-bordered flex-wrap">
      <button type="button" role="tab" class="tab" :class="{ 'tab-active': activeTab === 'datasets' }" @click="activeTab = 'datasets'">{{ tr('数据集') }}</button>
      <button type="button" role="tab" class="tab" :class="{ 'tab-active': activeTab === 'rules' }" @click="activeTab = 'rules'">{{ tr('自定义规则') }}</button>
      <button type="button" role="tab" class="tab" :class="{ 'tab-active': activeTab === 'settings' }" @click="activeTab = 'settings'">{{ tr('扫描策略与设置') }}</button>
      <button type="button" role="tab" class="tab" :class="{ 'tab-active': activeTab === 'coverage' }" @click="activeTab = 'coverage'">{{ tr('覆盖缺口') }}</button>
      <button type="button" role="tab" class="tab" :class="{ 'tab-active': activeTab === 'lookup' }" @click="activeTab = 'lookup'">{{ tr('在线诊断') }}</button>
    </div>

    <!-- Datasets -->
    <section v-if="activeTab === 'datasets'" class="card border border-base-300 bg-base-100 p-4 space-y-4">
      <div class="flex flex-wrap items-end justify-between gap-3">
        <div class="flex flex-wrap items-end gap-2">
          <label class="form-control">
            <span class="label-text text-xs">{{ tr('上传源标识') }}</span>
            <input v-model="uploadSource" type="text" class="input input-bordered input-sm font-mono w-48" placeholder="azure_frontdoor" />
          </label>
          <input ref="uploadInput" type="file" class="hidden" accept=".json,.txt" @change="handleUpload" />
          <button type="button" class="btn btn-sm" :disabled="busy" @click="uploadInput?.click()">{{ tr('上传数据集') }}</button>
        </div>
        <button type="button" class="btn btn-primary btn-sm" :disabled="busy" @click="refreshFeeds">{{ tr('拉取官方源') }}</button>
      </div>
      <div class="overflow-x-auto">
        <table class="table table-sm">
          <thead>
            <tr>
              <th>{{ tr('来源') }}</th>
              <th>{{ tr('状态') }}</th>
              <th class="text-right">{{ tr('条目数') }}</th>
              <th>{{ tr('差异摘要') }}</th>
              <th>{{ tr('拉取时间') }}</th>
              <th>{{ tr('操作') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="ds in datasets" :key="ds.id">
              <td class="font-mono text-xs">{{ ds.source }}</td>
              <td><span class="badge badge-sm badge-soft" :class="ds.status === 'active' ? 'badge-success' : ds.status === 'staged' ? 'badge-warning' : 'badge-ghost'">{{ ds.status }}</span></td>
              <td class="text-right tabular-nums">{{ ds.entry_count }}</td>
              <td class="font-mono text-xs opacity-75">{{ JSON.stringify(ds.diff_summary || {}) }}</td>
              <td class="text-xs whitespace-nowrap">{{ formatDateTime(ds.fetched_at) }}</td>
              <td class="space-x-1 whitespace-nowrap">
                <button v-if="ds.status === 'staged'" type="button" class="btn btn-xs btn-primary" :disabled="busy" @click="datasetAction(ds.id, 'activate')">{{ tr('激活') }}</button>
                <button v-if="ds.status === 'staged'" type="button" class="btn btn-xs btn-ghost" :disabled="busy" @click="datasetAction(ds.id, 'reject')">{{ tr('拒绝') }}</button>
              </td>
            </tr>
            <tr v-if="!datasets.length"><td colspan="6"><EmptyState :title="tr('暂无数据集记录')" :message="tr('点击「拉取官方源」或上传 Azure Service Tags / CIDR 列表。')" /></td></tr>
          </tbody>
        </table>
      </div>
    </section>

    <!-- Custom Rules -->
    <section v-if="activeTab === 'rules'" class="space-y-4">
      <div class="card border border-base-300 bg-base-100 p-4 space-y-3">
        <h2 class="font-semibold">{{ ruleForm.id ? tr('编辑自定义规则') : tr('新增自定义规则') }}</h2>
        <div class="grid gap-3 md:grid-cols-4">
          <label class="form-control">
            <span class="label-text text-xs">{{ tr('厂商') }}</span>
            <select v-model="ruleForm.provider_id" class="select select-bordered select-sm">
              <option v-for="p in providers" :key="p.id" :value="p.id">{{ p.name }} ({{ p.id }})</option>
            </select>
          </label>
          <label class="form-control">
            <span class="label-text text-xs">{{ tr('信号') }}</span>
            <select v-model="ruleForm.signal" class="select select-bordered select-sm">
              <option value="ip_range">ip_range</option>
              <option value="asn">asn</option>
              <option value="cname_suffix">cname_suffix</option>
              <option value="tls_name">tls_name</option>
              <option value="tls_issuer">tls_issuer</option>
              <option value="port_profile">port_profile</option>
            </select>
          </label>
          <label class="form-control">
            <span class="label-text text-xs">{{ tr('强度') }}</span>
            <select v-model="ruleForm.strength" class="select select-bordered select-sm">
              <option value="strong">{{ tr('强') }}</option>
              <option value="medium">{{ tr('中') }}</option>
              <option value="weak">{{ tr('弱') }}</option>
            </select>
          </label>
          <label class="form-control">
            <span class="label-text text-xs">{{ tr('匹配值') }}</span>
            <input v-model="ruleForm.value" type="text" class="input input-bordered input-sm font-mono" placeholder="203.0.113.0/24" />
          </label>
          <label class="form-control md:col-span-2">
            <span class="label-text text-xs">{{ tr('禁用内置规则 ID（可选）') }}</span>
            <input v-model="ruleForm.override_rule_id" type="text" class="input input-bordered input-sm font-mono" placeholder="cloudflare-ipv4-official" />
          </label>
          <label class="form-control md:col-span-2">
            <span class="label-text text-xs">{{ tr('备注') }}</span>
            <input v-model="ruleForm.note" type="text" class="input input-bordered input-sm" />
          </label>
        </div>
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-4 text-sm">
            <label class="label cursor-pointer gap-2"><input v-model="ruleForm.dedicated" type="checkbox" class="checkbox checkbox-xs" /><span>{{ tr('专用网段') }}</span></label>
            <label class="label cursor-pointer gap-2"><input v-model="ruleForm.enabled" type="checkbox" class="checkbox checkbox-xs" /><span>{{ tr('启用') }}</span></label>
          </div>
          <div class="space-x-2">
            <button v-if="ruleForm.id" type="button" class="btn btn-sm btn-ghost" @click="resetRuleForm">{{ tr('取消') }}</button>
            <button type="button" class="btn btn-sm btn-primary" :disabled="busy" @click="saveRule">{{ tr('保存规则') }}</button>
          </div>
        </div>
      </div>

      <div class="card border border-base-300 bg-base-100 p-4 overflow-x-auto">
        <table class="table table-sm">
          <thead>
            <tr>
              <th>{{ tr('厂商') }}</th>
              <th>{{ tr('信号') }}</th>
              <th>{{ tr('强度') }}</th>
              <th>{{ tr('匹配值') }}</th>
              <th>{{ tr('覆盖规则') }}</th>
              <th>{{ tr('启用') }}</th>
              <th>{{ tr('操作') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="rule in rules" :key="rule.id">
              <td class="font-mono text-xs">{{ rule.provider_id }}</td>
              <td>{{ cdnSignalLabel(rule.signal) }}</td>
              <td>{{ cdnStrengthLabel(rule.strength) }}</td>
              <td class="font-mono text-xs">{{ rule.value || '—' }}</td>
              <td class="font-mono text-xs opacity-75">{{ rule.override_rule_id || '—' }}</td>
              <td><span class="badge badge-xs" :class="rule.enabled ? 'badge-success' : 'badge-ghost'">{{ rule.enabled ? tr('是') : tr('否') }}</span></td>
              <td class="space-x-1 whitespace-nowrap">
                <button type="button" class="btn btn-xs btn-ghost" @click="editRule(rule)">{{ tr('编辑') }}</button>
                <button type="button" class="btn btn-xs btn-ghost text-error" :disabled="busy" @click="removeRule(rule.id)">{{ tr('删除') }}</button>
              </td>
            </tr>
            <tr v-if="!rules.length"><td colspan="7"><EmptyState :title="tr('暂无自定义规则')" :message="tr('使用上方表单补充自有网段或禁用内置规则。')" /></td></tr>
          </tbody>
        </table>
      </div>
    </section>

    <!-- Settings -->
    <section v-if="activeTab === 'settings'" class="card border border-base-300 bg-base-100 p-4 space-y-4">
      <div class="grid gap-4 md:grid-cols-2">
        <label class="label cursor-pointer justify-start gap-2">
          <input v-model="settings.feeds_enabled" type="checkbox" class="toggle toggle-sm" />
          <span>{{ tr('启用官方 IP 段自动拉取') }}</span>
        </label>
        <label class="label cursor-pointer justify-start gap-2">
          <input v-model="settings.auto_activate" type="checkbox" class="toggle toggle-sm" />
          <span>{{ tr('波动阈值内自动激活') }}</span>
        </label>
        <label class="form-control">
          <span class="label-text text-xs">{{ tr('刷新周期（小时）') }}</span>
          <input v-model.number="settings.refresh_interval_hours" type="number" min="1" max="720" class="input input-bordered input-sm" />
        </label>
        <label class="form-control">
          <span class="label-text text-xs">{{ tr('自动激活最大变化比例（0-1）') }}</span>
          <input v-model.number="settings.max_change_ratio" type="number" step="0.05" min="0" max="1" class="input input-bordered input-sm" />
        </label>
      </div>

      <div class="divider">{{ tr('扫描调度策略') }}</div>
      <div class="grid gap-3 md:grid-cols-4">
        <label v-for="(label, key) in { manual: tr('手动 / 搜索'), domain_scope: tr('域名范围端口'), automatic: tr('自动目标生成'), monitor: tr('监控任务') }" :key="key" class="form-control">
          <span class="label-text text-xs">{{ label }}</span>
          <select v-model="settings.scan_policy[key]" class="select select-bordered select-sm">
            <option value="full">full</option>
            <option value="web_ports">web_ports</option>
            <option value="skip">skip</option>
          </select>
        </label>
      </div>

      <div class="divider">{{ tr('多视角 DNS 参数（预留）') }}</div>
      <div class="grid gap-3 md:grid-cols-2">
        <label class="form-control">
          <span class="label-text text-xs">{{ tr('ECS 子网列表（每行一个）') }}</span>
          <textarea v-model="subnetsText" rows="4" class="textarea textarea-bordered font-mono text-xs"></textarea>
        </label>
        <div class="space-y-2">
          <label class="label cursor-pointer justify-start gap-2">
            <input v-model="settings.multi_view_dns.enabled" type="checkbox" class="toggle toggle-sm" />
            <span>{{ tr('启用多视角 DNS 探测') }}</span>
          </label>
          <label class="form-control">
            <span class="label-text text-xs">{{ tr('全局并发任务上限') }}</span>
            <input v-model.number="settings.multi_view_dns.max_active_tasks" type="number" min="1" max="200" class="input input-bordered input-sm" />
          </label>
          <label class="form-control">
            <span class="label-text text-xs">{{ tr('单任务域名上限') }}</span>
            <input v-model.number="settings.multi_view_dns.max_domains_per_task" type="number" min="1" max="10000" class="input input-bordered input-sm" />
          </label>
        </div>
      </div>

      <div class="flex justify-end">
        <button type="button" class="btn btn-primary btn-sm" :disabled="busy" @click="saveSettings">{{ tr('保存设置') }}</button>
      </div>
    </section>

    <!-- Coverage -->
    <section v-if="activeTab === 'coverage'" class="card border border-base-300 bg-base-100 p-4 space-y-4">
      <div class="flex items-center justify-between">
        <h2 class="font-semibold">{{ tr('冲突与未覆盖 IP 段统计') }}</h2>
        <span class="badge badge-warning badge-soft">{{ tr('冲突总数') }}: {{ coverage.total_conflicts || 0 }}</span>
      </div>
      <div class="grid gap-4 md:grid-cols-2">
        <div>
          <h3 class="mb-2 text-sm font-medium">{{ tr('按厂商') }}</h3>
          <table class="table table-xs">
            <thead><tr><th>{{ tr('厂商') }}</th><th class="text-right">{{ tr('数量') }}</th><th></th></tr></thead>
            <tbody>
              <tr v-for="b in coverage.conflicts || []" :key="b.key">
                <td class="font-mono">{{ b.key }}</td>
                <td class="text-right tabular-nums">{{ b.doc_count }}</td>
                <td class="text-right"><button type="button" class="btn btn-xs btn-ghost" @click="quickRuleFromCoverage(b.key, null)">{{ tr('补规则') }}</button></td>
              </tr>
              <tr v-if="!(coverage.conflicts || []).length"><td colspan="3" class="text-center text-xs opacity-60">{{ tr('暂无冲突记录') }}</td></tr>
            </tbody>
          </table>
        </div>
        <div>
          <h3 class="mb-2 text-sm font-medium">{{ tr('未覆盖 ASN') }}</h3>
          <table class="table table-xs">
            <thead><tr><th>ASN</th><th class="text-right">{{ tr('数量') }}</th><th></th></tr></thead>
            <tbody>
              <tr v-for="b in coverage.uncovered_asns || []" :key="b.key">
                <td class="font-mono">{{ b.key }}</td>
                <td class="text-right tabular-nums">{{ b.doc_count }}</td>
                <td class="text-right"><button type="button" class="btn btn-xs btn-ghost" @click="quickRuleFromCoverage(null, b.key)">{{ tr('补规则') }}</button></td>
              </tr>
              <tr v-if="!(coverage.uncovered_asns || []).length"><td colspan="3" class="text-center text-xs opacity-60">{{ tr('暂无未覆盖 ASN') }}</td></tr>
            </tbody>
          </table>
        </div>
      </div>
    </section>

    <!-- Lookup -->
    <section v-if="activeTab === 'lookup'" class="space-y-4">
      <div class="card border border-base-300 bg-base-100 p-4 space-y-3">
        <div class="grid gap-3 md:grid-cols-4">
          <label class="form-control">
            <span class="label-text text-xs">{{ tr('查询类型') }}</span>
            <select v-model="lookupForm.mode" class="select select-bordered select-sm">
              <option value="ip">IP</option>
              <option value="domain">{{ tr('域名') }}</option>
            </select>
          </label>
          <label class="form-control">
            <span class="label-text text-xs">{{ lookupForm.mode === 'ip' ? 'IP' : tr('域名') }}</span>
            <input v-model="lookupForm.target" type="text" class="input input-bordered input-sm font-mono" :placeholder="lookupForm.mode === 'ip' ? '104.16.132.229' : 'www.example.com'" />
          </label>
          <label v-if="lookupForm.mode === 'ip'" class="form-control">
            <span class="label-text text-xs">ASN ({{ tr('可选') }})</span>
            <input v-model="lookupForm.asn" type="text" class="input input-bordered input-sm font-mono" placeholder="AS13335" />
          </label>
          <label v-else class="form-control">
            <span class="label-text text-xs">CNAME ({{ tr('可选') }})</span>
            <input v-model="lookupForm.cname" type="text" class="input input-bordered input-sm font-mono" placeholder="a.cloudfront.net" />
          </label>
          <div class="flex items-end">
            <button type="button" class="btn btn-primary btn-sm" :disabled="busy || !lookupForm.target.trim()" @click="runLookup">{{ tr('执行诊断') }}</button>
          </div>
        </div>
      </div>
      <CdnDetailCard v-if="lookupResult" :cdn="lookupResult" :title="tr('诊断结果')" />
    </section>
  </main>
</template>
