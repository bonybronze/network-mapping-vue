import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'
import { computed, reactive, ref, watch } from 'vue'
import { parse } from 'vue/compiler-sfc'
import { asnValues, canonicalAsn } from '../utils/asnGroups.js'

const { descriptor } = parse(readFileSync(new URL('./GroupValueInput.vue', import.meta.url), 'utf8'))
const source = descriptor.scriptSetup.content.replace(/^import .*$/gm, '')

function picker(options, result) {
  const props = reactive({ modelValue: '', users: [], ...options })
  const pending = ref(0)
  const context = {
    computed, ref, watch, AbortController, asnValues, canonicalAsn, onBeforeUnmount() {},
    defineModel: () => ref(options.draft ?? ''),
    defineProps: () => props,
    defineEmits: () => (event, value) => {
      if (event === 'pending') pending.value += value
      else props.modelValue = value
    },
    tr: text => text, groupData: data => data, groupError: e => e.message,
    http: { post: async (_, body) => ({ kind: body.kind, ...result }) },
  }
  return { props, pending, ...vm.runInNewContext(source + '\n;({ choose, tags, tagStart, update, values, error })', context) }
}

test('large all-user groups retain every eligible recipient across badge pages', async () => {
  const users = Array.from({ length: 1100 }, (_, id) => ({ id: id + 1, username: String(id), email: id ? 'mail@example.org' : null }))
  for (const emailOnly of [true, false]) {
    const input = picker({ kind: 'user', modelValue: [2], users, emailOnly }, { user_mode: 'all', user_ids: [] })
    await input.choose({ id: 'group' })
    assert.equal(input.props.modelValue.length, emailOnly ? 1099 : 1100)
    assert.equal(input.props.modelValue.includes(1), !emailOnly)
    assert.equal(input.tags.value.length, 100)
    input.tagStart.value = 1000
    assert.equal(input.tags.value.at(-1).value, 1100)
    input.update(input.values.value.filter(id => id !== 1100))
    assert.equal(input.props.modelValue.length, emailOnly ? 1098 : 1099)
    assert.equal(input.pending.value, 0)
  }
})

test('explicit recipients are intersected with eligible accounts', async () => {
  const input = picker({ kind: 'user', users: [{ id: 1, username: 'A' }], modelValue: [] }, { user_mode: 'selected', user_ids: [1, 2] })
  await input.choose({ id: 'group' })
  assert.deepEqual([...input.props.modelValue], [1])
})

test('incompatible groups and oversized target lists leave previous values intact', async () => {
  for (const options of [{ kind: 'ip', family: 'ipv4' }, { kind: 'domain', maximum: 1 }, { kind: 'ip' }]) {
    const result = options.family ? { values: ['2001:db8::/64'] } : { kind: 'domain', values: ['example.org'] }
    const input = picker({ ...options, modelValue: 'existing' }, result)
    await input.choose({ id: 'group' })
    assert.ok(input.error.value)
    assert.equal(input.props.modelValue, 'existing')
  }
})

test('port ranges keep comma serialization and merge duplicates', async () => {
  const input = picker({ kind: 'port', modelValue: '80,443' }, { values: ['443', '8000-8100'] })
  await input.choose({ id: 'group' })
  assert.equal(input.props.modelValue, '80,443,8000-8100')
})

test('ASN groups add numeric members and retain readable, deduplicated tags', async () => {
  const input = picker({ kind: 'asn', modelValue: 'AS64512，64513' }, { values: [64513, 4294967295] })
  await input.choose({ id: 'group' })
  assert.equal(input.props.modelValue, '64512\n64513\n4294967295')
  assert.equal(input.tags.value.at(-1).label, 'AS4294967295')
  assert.equal(input.pending.value, 0)
})
