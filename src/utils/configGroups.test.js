import test from 'node:test'
import assert from 'node:assert/strict'
import { groupForm, groupPayload, groupSummary, groupOptionSummary, groupError } from './configGroups.js'
import { i18n } from '../i18n/index.js'

i18n.global.locale.value = 'zh-CN'

test('all users remain a rule without copying the selected roster into the payload', () => {
  const form = groupForm(null, 'user')
  Object.assign(form, { name: '  Team  ', user_mode: 'all', user_ids: [1, 2] })
  assert.deepEqual(groupPayload(form), { name: 'Team', description: '', kind: 'user', user_mode: 'all', user_ids: [] })
  form.user_mode = 'selected'
  assert.deepEqual(groupPayload(form).user_ids, [1, 2])
  form.user_ids = []
  assert.throws(() => groupPayload(form))
})

test('editing preserves revisions and API-normalized entries across every group type', () => {
  for (const [kind, values] of [['ip', ['192.0.2.0/24', '2001:db8::1/128']], ['domain', ['example.com', 'www.example.com']], ['asn', [123, 456]], ['country', ['CN', 'US']], ['port', ['1-11000', '34962-34964', '65535']]]) {
    const form = groupForm({ id: 'group', revision: 7, name: 'Saved', kind, values })
    const payload = groupPayload(form)
    assert.equal(payload.expected_revision, 7)
    assert.equal(payload.kind, kind)
    assert.equal(Object.hasOwn(payload, 'user_mode'), false)
    assert.deepEqual(payload.values, kind === 'port' ? [values.join(',')] : values.map(String))
  }
  const form = groupForm(null, 'asn')
  Object.assign(form, { name: 'ASNs', text: 'AS123, 123\nAS456\t789' })
  assert.deepEqual(groupPayload(form).values, ['AS123', '123', 'AS456', '789'])
  assert.equal(Object.hasOwn(groupPayload(form), 'expected_revision'), false)
})

test('domain text separators preserve input for server normalization and preview', () => {
  const form = groupForm(null, 'domain')
  Object.assign(form, { name: 'Domains', text: 'Example.COM., example.com\nwww.example.com\txn--fiqs8s.example' })
  assert.deepEqual(groupPayload(form), { name: 'Domains', description: '', kind: 'domain', values: ['Example.COM.', 'example.com', 'www.example.com', 'xn--fiqs8s.example'] })
  assert.equal(groupSummary({ kind: 'domain', preview: ['example.com', 'www.example.com'] }), 'example.com, www.example.com')
})

test('empty content cannot become an unrestricted selection and port errors reach the server intact', () => {
  const form = groupForm(null, 'port')
  form.name = 'Ports'
  assert.throws(() => groupPayload(form))
  form.text = '80,,443'
  assert.deepEqual(groupPayload(form).values, ['80,,443'])
  assert.match(groupSummary({ kind: 'user', user_mode: 'all' }), /所有用户/)
  assert.equal(groupSummary({ kind: 'asn', preview: [123, 456] }), 'AS123, AS456')
  assert.equal(groupError({ response: { data: { code: 'group_conflict' } } }), '组已被修改，请重新加载后再操作')
})


test('selection previews use all supplied values and explicitly mark partial previews', () => {
  const preview = Array.from({ length: 8 }, (_, index) => `192.0.2.${index}/32`)
  assert.equal(groupOptionSummary({ kind: 'ip', preview, item_count: 8 }), preview.join(', '))
  assert.equal(groupOptionSummary({ kind: 'ip', preview, item_count: 2000 }), preview.join(', ') + ', …')
  assert.equal(groupOptionSummary({ kind: 'asn', preview: [123, 456, 789, 1011], item_count: 4 }), 'AS123, AS456, AS789, AS1011')
  assert.equal(groupOptionSummary({ kind: 'user', user_mode: 'all' }), groupSummary({ kind: 'user', user_mode: 'all' }))
})
