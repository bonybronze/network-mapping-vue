import { test } from 'node:test'
import assert from 'node:assert/strict'
import { importRules, maxRuleBytes, newRule, parseRules, ruleChanges, ruleRows, rulesText, upsertRule } from './productRules.js'
const packageOf = () => ({ schema_version: 2, ruleset_revision: 11, rules: [], jarm_rules: [], native_rules: [] })
test('complete packages and single-rule fragments roundtrip without losing native/JARM metadata', () => {
  const document = packageOf()
  document.native_rules.push({ id: 'sliver_mtls_listener_profile', name: 'Sliver', enabled: false, references: ['https://example.invalid'] })
  const rule = { ...newRule('jarm_rules'), id: 'lab_tls', fingerprints: ['a'.repeat(62)], corroborates: ['sliver'] }
  const imported = importRules(document, rulesText({ group: 'jarm_rules', rule }))
  assert.deepEqual(parseRules(rulesText(imported)), imported)
  assert.deepEqual(imported.native_rules, document.native_rules)
  assert.equal(document.jarm_rules.length, 0)
  assert.equal(imported.jarm_rules[0].corroborates[0], 'sliver')
})
test('edits are immutable and IDs remain unique across all rule types', () => {
  const document = upsertRule(packageOf(), 'rules', { ...newRule('rules'), id: 'example' })
  const next = upsertRule(document, 'rules', { ...document.rules[0], enabled: false }, 'example')
  assert.equal(document.rules[0].enabled, true)
  assert.equal(next.rules[0].enabled, false)
  assert.throws(() => upsertRule(document, 'jarm_rules', { ...newRule('jarm_rules'), id: 'example' }), /重复/)
  assert.throws(() => upsertRule(document, 'rules', { id: '../path' }), /格式/)
})
test('publication summary distinguishes additions, modifications, disablement and removal', () => {
  const before = packageOf()
  before.rules = [{ id: 'keep', enabled: true }, { id: 'remove' }]
  const after = packageOf()
  after.rules = [{ id: 'keep', enabled: false }]
  after.jarm_rules = [{ id: 'add' }]
  assert.deepEqual(ruleChanges(before, after), { added: 1, changed: 1, removed: 1 })
  assert.equal(ruleRows(after).length, 2)
})
test('malformed, oversized and structurally invalid imports leave the existing library available', () => {
  for (const text of ['null', '[]', '{}', '{', '{"schema_version":2,"rules":{}}', '{"schema_version":2,"rules":[],"jarm_rules":{}}']) assert.throws(() => parseRules(text))
  assert.throws(() => parseRules(' '.repeat(maxRuleBytes + 1)), /512/)
  const legacy = { schema_version: 1, ruleset_revision: 6, rules: [] }
  assert.deepEqual(parseRules(rulesText(legacy)), legacy)
})

test('invalid entries in every rule group and single-rule imports preserve the local draft', () => {
  let draft = upsertRule(packageOf(), 'rules', { ...newRule('rules'), id: 'local_edit' })
  const before = rulesText(draft)
  const invalid = [null, [], true, 1, 'rule', {}, { id: null }, { id: [] }, { id: 'bad', references: 'url' }, { id: 'bad', fingerprints: [null] }, { id: 'bad', corroborates: {} }, { id: 'bad', product: [] }]
  for (const group of ['rules', 'jarm_rules', 'native_rules']) {
    for (const entry of invalid) {
      const value = { ...packageOf(), [group]: [entry] }
      assert.throws(() => { draft = importRules(draft, rulesText(value)) })
      assert.equal(rulesText(draft), before)
      assert.doesNotThrow(() => ruleChanges(packageOf(), draft))
      assert.throws(() => importRules(draft, rulesText({ group, rule: entry })))
    }
  }
})

test('publication scopes and task labels distinguish new-only from persisted replay', async () => {
  const { publicationModes, reidentifyModes, backfillLabel } = await import('./productRules.js')
  assert.deepEqual(publicationModes.map(mode => mode.value), ['new_only', 'existing'])
  assert.deepEqual(reidentifyModes.map(mode => mode.value), ['existing', 'all'])
  assert.equal(backfillLabel(null), '未安排存量更新')
  assert.equal(backfillLabel({ status: 'paused' }), '已暂停')
  assert.equal(backfillLabel({ status: 'superseded' }), '已由新版本替代')
  assert.equal(backfillLabel({ status: 'completed' }), '更新完成')
})

test('progress polling preserves editor objects and ignores unexpected document payloads', async () => {
  const { mergeRuleProgress } = await import('./productRules.js')
  const document = packageOf()
  const draft = { ...packageOf(), rules: [{ id: 'unsaved' }] }
  const versions = [{ revision: 11 }]
  const initial = { revision: 11, document, draft, versions }
  const next = mergeRuleProgress(initial, { revision: 12, backfill: { status: 'paused' }, document: {}, draft: {} })
  assert.equal(next.revision, 12)
  assert.equal(next.backfill.status, 'paused')
  assert.equal(next.document, document)
  assert.equal(next.draft, draft)
  assert.equal(next.versions, versions)
  assert.equal(initial.revision, 11)
})
