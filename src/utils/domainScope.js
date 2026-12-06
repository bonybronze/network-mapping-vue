import { tr } from '../i18n/index.js'

export const MAX_AUTO_ROOTS_PER_DAY = 100000
export const DEFAULT_AUTO_ROOTS_PER_DAY = 1000

export const scopeModes = {
  get paused() { return tr('暂停') },
  get discover() { return tr('仅发现') },
  get resolve() { return tr('发现 + DNS 解析') },
  get scan() { return tr('发现 + 解析 + 端口扫描') },
}

export const rootInclusionModes = {
  get auto() { return tr('全自动纳入（含主动枚举）') },
  get auto_passive() { return tr('自动纳入，仅被动发现') },
  get manual() { return tr('人工确认') },
}

export const assetStatuses = {
  get candidate() { return tr('待解析') },
  get resolved() { return tr('已解析') },
  get unresolved() { return tr('无法解析') },
  get wildcard_only() { return tr('仅泛解析') },
  get stale() { return tr('已失联') },
  get excluded() { return tr('已排除') },
}

export const assetStatusBadges = {
  candidate: 'badge-ghost',
  resolved: 'badge-success',
  unresolved: 'badge-warning',
  wildcard_only: 'badge-warning',
  stale: 'badge-neutral',
  excluded: 'badge-error',
}

export const assetSources = {
  get seed() { return tr('种子') },
  get manual() { return tr('手动导入') },
  get ct_crtsh() { return tr('证书透明度') },
  get local_inventory() { return tr('本地资产库') },
}

export const scopeModules = ['ct_crtsh', 'local_inventory']

export const jobStatuses = {
  get pending() { return tr('排队中') },
  get running() { return tr('运行中') },
  get succeeded() { return tr('成功') },
  get partial() { return tr('部分完成') },
  get failed() { return tr('失败') },
  get cancelled() { return tr('已取消') },
}

export const jobStatusBadges = {
  pending: 'badge-ghost', running: 'badge-info', succeeded: 'badge-success',
  partial: 'badge-warning', failed: 'badge-error', cancelled: 'badge-neutral',
}

export const sortOptions = {
  get first_seen() { return tr('首次发现时间') },
  get last_seen() { return tr('最近发现时间') },
  get last_resolved() { return tr('最近解析时间') },
  get confidence() { return tr('置信度') },
  get domain() { return tr('域名') },
}

const scopeErrors = {
  get scope_not_found() { return tr('范围不存在或无权查看') },
  get scope_forbidden() { return tr('没有管理该范围的权限') },
  get scope_revision_conflict() { return tr('范围已被他人修改，请刷新后重试') },
  get scope_paused() { return tr('范围已暂停，无法立即运行') },
  get scope_not_resolving() { return tr('该范围未开启 DNS 解析') },
  get authorization_required() { return tr('需要先完成扫描授权确认') },
  get discovery_unavailable() { return tr('域名资产存储暂不可用，请稍后重试') },
  get invalid_query() { return tr('查询语法有误') },
  get invalid_cursor() { return tr('分页游标已失效，请回到第一页') },
  get asset_not_found() { return tr('域名资产不存在') },
  get import_1_to_10000_domains() { return tr('每次可导入 1～10000 个域名') },
  get select_1_to_500_domains() { return tr('请选择 1～500 个域名') },
  get unknown_module() { return tr('未知的发现模块') },
  get invalid_scope_name() { return tr('名称长度须为 1～128 个字符') },
}

/** Server error payload → readable message (server messages are already localized text). */
export function scopeError(error) {
  const body = error?.response?.data
  if (body?.code === 'invalid_scope' || body?.code === 'invalid_query') return body.message || scopeErrors[body.code]
  return scopeErrors[body?.code] || body?.message || tr('请求失败，请稍后重试')
}

export function parseLines(text) {
  return [...new Set(String(text || '').split(/[\s,;]+/).map(item => item.trim()).filter(Boolean))]
}

export function defaultScopeForm() {
  return {
    name: '', enabled: true, mode: 'discover',
    domains: '', networks: '', network_domains: false,
    excluded_domains: '', authorized_cidrs: '', excluded_cidrs: '',
    resolver_id: '', ports: '',
    modules: {
      ct_crtsh: { enabled: true, interval_seconds: 86400 },
      local_inventory: { enabled: true, interval_seconds: 86400 },
    },
    root_inclusion: 'auto', max_auto_roots_per_day: DEFAULT_AUTO_ROOTS_PER_DAY,
    included_roots: [],
    budget: {
      max_depth: 2, dns_refresh_seconds: 86400, port_refresh_seconds: 604800,
      retry_seconds: 900, dns_batch_size: 250, port_batch_size: 500,
    },
    revision: null,
  }
}

const lines = list => (list || []).join('\n')

export function scopeToForm(scope) {
  const base = defaultScopeForm()
  const config = scope?.config || {}
  return {
    ...base,
    name: scope?.name || '',
    enabled: scope?.enabled ?? true,
    mode: config.mode || base.mode,
    domains: lines(config.domains),
    networks: lines(config.networks),
    network_domains: Boolean(config.network_domains),
    excluded_domains: lines(config.excluded_domains),
    authorized_cidrs: lines(config.authorized_cidrs),
    excluded_cidrs: lines(config.excluded_cidrs),
    resolver_id: config.resolver_id || '',
    ports: config.ports || '',
    modules: {
      ct_crtsh: { ...base.modules.ct_crtsh, ...config.modules?.ct_crtsh },
      local_inventory: { ...base.modules.local_inventory, ...config.modules?.local_inventory },
    },
    root_inclusion: config.root_inclusion || base.root_inclusion,
    max_auto_roots_per_day: config.max_auto_roots_per_day ?? base.max_auto_roots_per_day,
    included_roots: config.included_roots || [],
    budget: { ...base.budget, ...config.budget },
    revision: scope?.revision ?? null,
  }
}

const integer = value => Number.parseInt(value, 10)

export function formToPayload(form) {
  const payload = {
    name: form.name.trim(),
    enabled: Boolean(form.enabled),
    config: {
      mode: form.mode,
      domains: parseLines(form.domains).map(name => name.toLowerCase().replace(/\.$/, '')),
      networks: parseLines(form.networks),
      network_domains: Boolean(form.network_domains),
      excluded_domains: parseLines(form.excluded_domains).map(name => name.toLowerCase().replace(/\.$/, '')),
      authorized_cidrs: parseLines(form.authorized_cidrs),
      excluded_cidrs: parseLines(form.excluded_cidrs),
      resolver_id: form.resolver_id || '',
      ports: String(form.ports || '').trim(),
      modules: Object.fromEntries(scopeModules.map(module => [module, {
        enabled: Boolean(form.modules[module].enabled),
        interval_seconds: integer(form.modules[module].interval_seconds),
      }])),
      root_inclusion: form.root_inclusion,
      max_auto_roots_per_day: integer(form.max_auto_roots_per_day),
      included_roots: form.included_roots || [],
      budget: Object.fromEntries(Object.entries(form.budget).map(([key, value]) => [key, integer(value)])),
    },
  }
  if (form.revision != null) payload.revision = form.revision
  return payload
}

const cidrPattern = /^(\d{1,3}(\.\d{1,3}){3}|[0-9a-f:]+)\/\d{1,3}$/i

/** Client-side checks mirroring the server bounds; the server stays authoritative. */
export function validateScopeForm(form) {
  const errors = []
  const payload = formToPayload(form)
  const config = payload.config
  const inRange = (value, min, max) => Number.isInteger(value) && value >= min && value <= max
  if (!payload.name || payload.name.length > 128) errors.push(tr('名称长度须为 1～128 个字符'))
  if (!config.domains.length && !config.networks.length) errors.push(tr('至少需要一个根域或网段种子'))
  const badNetworks = [...config.networks, ...config.authorized_cidrs, ...config.excluded_cidrs].filter(value => !cidrPattern.test(value))
  if (badNetworks.length) errors.push(tr('网段格式无效：{0}', [badNetworks.slice(0, 3).join('、')]))
  if (config.network_domains && !config.networks.length) errors.push(tr('纳入网段内域名需要配置网段种子'))
  if (config.mode === 'scan' && !config.authorized_cidrs.length) errors.push(tr('端口扫描模式需要配置授权网段'))
  if (!inRange(config.max_auto_roots_per_day, 1, MAX_AUTO_ROOTS_PER_DAY)) errors.push(tr('每日自动纳入根域上限须为 1～{0}', [MAX_AUTO_ROOTS_PER_DAY]))
  for (const module of scopeModules) {
    if (!inRange(config.modules[module].interval_seconds, 300, 2592000)) errors.push(tr('模块运行周期须为 300～2592000 秒'))
  }
  const budget = config.budget
  if (!inRange(budget.max_depth, 0, 5) || !inRange(budget.dns_refresh_seconds, 300, 2592000)
    || !inRange(budget.port_refresh_seconds, 300, 31536000) || !inRange(budget.retry_seconds, 30, 86400)
    || !inRange(budget.dns_batch_size, 1, 1000) || !inRange(budget.port_batch_size, 1, 500)) {
    errors.push(tr('预算参数超出范围'))
  }
  return [...new Set(errors)]
}

const quote = value => `"${String(value).replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`

/** Quick filters + free query → asset query language. */
export function buildAssetQuery({ query = '', status = '', source = '', minConfidence = 0, authorizedOnly = false } = {}) {
  const parts = []
  const free = query.trim()
  if (free) parts.push(`(${free})`)
  if (status) parts.push(`status = ${quote(status)}`)
  if (source) parts.push(`source = ${quote(source)}`)
  if (Number(minConfidence) > 0) parts.push(`confidence >= ${Number(minConfidence)}`)
  if (authorizedOnly) parts.push('authorized = true')
  return parts.join(' AND ')
}

export function formatInterval(seconds) {
  const value = Number(seconds) || 0
  if (value % 86400 === 0) return tr('{0} 天', [value / 86400])
  if (value % 3600 === 0) return tr('{0} 小时', [value / 3600])
  if (value % 60 === 0) return tr('{0} 分钟', [value / 60])
  return tr('{0} 秒', [value])
}
