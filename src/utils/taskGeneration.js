import { tr } from '../i18n/index.js'

export const generationDefaults = {
  cidrs: [], excluded_cidrs: [], asns: [], excluded_asns: [], locations: [], excluded_locations: [],
  strategy: 'smart_refresh', scan_profile: 'port_only', ports: '80,443', priority: 0,
  ipv4_task_prefix: 24, ipv6_task_prefix: 120, pending_low_watermark: 2, pending_high_watermark: 5,
  interval_seconds: 30, daily_task_limit: 0, daily_address_limit: 0,
  repeat_after_seconds: 604800, failure_backoff_seconds: 300, change_refresh_seconds: 3600,
  max_data_age_days: 240,
}

export function generationForm(policy = null, defaults = generationDefaults) {
  const document = JSON.parse(JSON.stringify({ ...defaults, ...policy?.document }))
  return {
    id: policy?.id || null, revision: policy?.revision || 0, name: policy?.name || '', document,
    cidrsText: document.cidrs.join('\n'), excludedText: document.excluded_cidrs.join('\n'),
    asnsText: document.asns.map(n => `AS${n}`).join(', '), excludedAsnsText: document.excluded_asns.map(n => `AS${n}`).join(', '),
  }
}

export function parseAsns(text) {
  const tokens = text.split(/[\s,，]+/).filter(Boolean)
  if (tokens.length > 128 || tokens.some(token => !/^(?:AS)?\d+$/i.test(token))) throw new Error(tr('ASN 须为 AS64512 或非零整数，每组最多 128 个。'))
  const values = tokens.map(token => Number(token.replace(/^AS/i, '')))
  if (values.some(n => !Number.isSafeInteger(n) || n < 1 || n > 4294967295)) throw new Error(tr('ASN 须为 AS64512 或非零整数，每组最多 128 个。'))
  return [...new Set(values)].sort((a, b) => a - b)
}

export function generationPayload(form) {
  const document = JSON.parse(JSON.stringify(form.document))
  document.cidrs = form.cidrsText.split(/\r?\n/).map(s => s.trim()).filter(Boolean)
  document.excluded_cidrs = form.excludedText.split(/\r?\n/).map(s => s.trim()).filter(Boolean)
  document.asns = parseAsns(form.asnsText)
  document.excluded_asns = parseAsns(form.excludedAsnsText)
  document.ports = document.ports.replace(/\s*-\s*/g, '-').split(/[,\n]+/).map(s => s.trim()).filter(Boolean).join(',')
  for (const key of ['locations', 'excluded_locations']) {
    document[key] = document[key].map(location => ({
      country: String(location.country || '').trim().toUpperCase(),
      region: String(location.region || '').trim().toUpperCase() || null,
      city_id: location.city_id === '' || location.city_id == null ? null : Number(location.city_id),
    }))
    if (document[key].some(l => !/^[A-Z]{2}$/.test(l.country) || (l.region && !/^[A-Z0-9-]{1,8}$/.test(l.region)) || (l.city_id != null && (!Number.isInteger(l.city_id) || l.city_id < 1 || l.city_id > 4294967295)))) throw new Error(tr('请填写两位国家代码、有效行政区代码和城市 GeoNames ID。'))
  }
  if (!document.cidrs.length && !document.asns.length) throw new Error(tr('目标网段和包含 ASN 至少填写一项。'))
  if (!document.ports) throw new Error(tr('请检查并手动填写目标端口。'))
  if (!form.name.trim()) throw new Error(tr('请填写策略名称。'))
  return { name: form.name.trim(), document, expected_revision: form.revision }
}

export function generationStatus(status) {
  return ({
    get waiting() { return tr('等待生成') }, get generated() { return tr('已生成') },
    get queue_full() { return tr('队列水位已满足') }, get cooldown() { return tr('目标冷却中') },
    get no_matching_targets() { return tr('无匹配目标') }, get scanner_unavailable() { return tr('扫描器离线或能力不匹配') },
    get data_unavailable() { return tr('目标数据不可用') }, get generation_failed() { return tr('生成失败') },
    get budget_exhausted() { return tr('每日预算已耗尽') }, get platform_queue_full() { return tr('平台队列已满') },
  })[status] || status || tr('等待生成')
}

export function bindingPayload(form, revision) {
  return {
    mode: form.mode, policy_id: form.mode === 'custom' ? form.policy_id : null,
    policy_revision: form.mode === 'custom' ? form.policy_revision : null,
    accept_global: form.mode === 'custom' && Boolean(form.accept_global),
    paused: form.mode === 'custom' && Boolean(form.paused), expected_revision: revision,
  }
}
