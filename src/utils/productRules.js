export const ruleGroups = ['rules', 'jarm_rules', 'native_rules']
export const maxRuleBytes = 512 * 1024
export const cloneRules = value => JSON.parse(JSON.stringify(value))
export const rulesText = value => JSON.stringify(value, null, 2)

export function parseRules(text) {
  if (new TextEncoder().encode(text).length > maxRuleBytes) throw new Error('规则包超过 512 KiB')
  const value = JSON.parse(text)
  if (!value || Array.isArray(value) || typeof value !== 'object') throw new Error('规则包必须是 JSON 对象')
  if (![1, 2].includes(value.schema_version) || !Array.isArray(value.rules)) throw new Error('规则包格式无效')
  for (const group of ruleGroups) {
    if (value[group] !== undefined && !Array.isArray(value[group])) throw new Error('规则列表必须是数组')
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
