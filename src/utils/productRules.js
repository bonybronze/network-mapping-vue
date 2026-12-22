export const ruleGroups = ['rules', 'jarm_rules', 'native_rules']
export const maxRuleBytes = 512 * 1024
export const cloneRules = value => JSON.parse(JSON.stringify(value))
export const rulesText = value => JSON.stringify(value, null, 2)

function validateRuleEntry(rule) {
  if (!rule || typeof rule !== 'object' || Array.isArray(rule) || typeof rule.id !== 'string') throw new Error('规则包格式无效')
  if (rule.name != null && typeof rule.name !== 'string') throw new Error('规则包格式无效')
  if (rule.product != null && (typeof rule.product !== 'object' || Array.isArray(rule.product))) throw new Error('规则包格式无效')
  for (const field of ['references', 'fingerprints', 'corroborates']) {
    if (rule[field] != null && (!Array.isArray(rule[field]) || rule[field].some(value => typeof value !== 'string'))) throw new Error('规则包格式无效')
  }
}

export function parseRules(text) {
  if (new TextEncoder().encode(text).length > maxRuleBytes) throw new Error('规则包超过 512 KiB')
  const value = JSON.parse(text)
  if (!value || Array.isArray(value) || typeof value !== 'object') throw new Error('规则包必须是 JSON 对象')
  if (![1, 2].includes(value.schema_version) || !Array.isArray(value.rules)) throw new Error('规则包格式无效')
  for (const group of ruleGroups) {
    if (value[group] !== undefined && !Array.isArray(value[group])) throw new Error('规则列表必须是数组')
    for (const rule of value[group] || []) validateRuleEntry(rule)
  }
  return value
}

export function ruleRows(document) {
  return ruleGroups.flatMap(group => (document?.[group] || []).map(rule => ({ group, rule })))
}

export function ruleChanges(before, after) {
  const previous = new Map(ruleRows(before).map(({ group, rule }) => [`${group}/${rule.id}`, rule]))
  const next = new Map(ruleRows(after).map(({ group, rule }) => [`${group}/${rule.id}`, rule]))
  return {
    added: [...next.keys()].filter(id => !previous.has(id)).length,
    changed: [...next].filter(([id, rule]) => previous.has(id) && JSON.stringify(previous.get(id)) !== JSON.stringify(rule)).length,
    removed: [...previous.keys()].filter(id => !next.has(id)).length,
  }
}

export function newRule(group) {
  if (group === 'jarm_rules') return { id: '', name: '', enabled: true, origin: 'custom', fingerprints: [], source_url: null, corroborates: [] }
  return {
    id: '', enabled: true, product: { id: '', name: '', component: null },
    source: 'tls_leaf', basis: 'certificate_template',
    match: { all: [{ field: 'subject_dn', op: 'eq', value: '' }] }, references: [],
  }
}

export function upsertRule(document, group, rule, originalId = null) {
  if (!ruleGroups.includes(group)) throw new Error('规则类型无效')
  validateRuleEntry(rule)
  if (!/^[a-z][a-z0-9_-]{0,79}$/.test(rule.id || '')) throw new Error('规则 ID 格式无效')
  const next = cloneRules(document)
  const duplicate = ruleRows(next).some(row => row.rule.id === rule.id && !(row.group === group && row.rule.id === originalId))
  if (duplicate) throw new Error('规则 ID 重复')
  next[group] ||= []
  const index = next[group].findIndex(item => item.id === originalId)
  if (index >= 0) next[group][index] = cloneRules(rule)
  else next[group].push(cloneRules(rule))
  return next
}

export function importRules(document, text) {
  if (new TextEncoder().encode(text).length > maxRuleBytes) throw new Error('规则包超过 512 KiB')
  const fragment = JSON.parse(text)
  if (ruleGroups.includes(fragment?.group) && fragment.rule) return upsertRule(document, fragment.group, fragment.rule)
  return parseRules(text)
}

export const publicationModes = [
  { value: 'new_only', label: '只影响最新', description: '仅新进入识别流程的数据使用新规则，不扫描或重算已有结果。' },
  { value: 'existing', label: '更新已有识别结果', description: '同时更新当前资产的识别结果，保留历史任务结果。' },
]
export const reidentifyModes = [
  { value: 'existing', label: '更新已有识别结果' },
  { value: 'all', label: '手动更新所有' },
]
export function backfillLabel(job) {
  if (!job) return '未安排存量更新'
  return { queued: '等待更新', running: '后台更新中', paused: '已暂停', failed: '更新失败', cancelled: '已取消', superseded: '已由新版本替代', completed: '更新完成' }[job.status] || '未安排存量更新'
}

// Preserve large editor objects while replacing only lightweight polling fields.
export function mergeRuleProgress(status, progress) {
  const next = { ...status }
  for (const field of ['revision', 'generation', 'sha256', 'mode', 'loaded', 'backfill', 'last_backfill_completed_at']) {
    if (Object.hasOwn(progress, field)) next[field] = progress[field]
  }
  return next
}
