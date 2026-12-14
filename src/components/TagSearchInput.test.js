import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'
import { asnBatch } from '../utils/asnGroups.js'
import { ipBatch } from '../utils/ipEntries.js'

const source = readFileSync(new URL('./TagSearchInput.vue', import.meta.url), 'utf8')
const handler = source.slice(source.indexOf('function paste('), source.indexOf('// A manual popover'))

function paste(text, { value = '', start = 0, end = value.length, maxlength = 32768, batchPaste = true } = {}) {
  const pasteTooLong = { value: false }
  const run = vm.runInNewContext(handler + '\n;paste', { props: { batchPaste, maxlength }, pasteTooLong, Event })
  const result = { prevented: false, value, events: [] }
  run({
    clipboardData: { getData: () => text },
    preventDefault() { result.prevented = true },
    currentTarget: {
      value, selectionStart: start, selectionEnd: end,
      setRangeText(batch, from, to) { result.value = value.slice(0, from) + batch + value.slice(to) },
      dispatchEvent(event) { result.events.push(event.type) },
    },
  })
  return { ...result, tooLong: pasteTooLong.value }
}

test('multiline paste keeps distinct ASN and IP entries while replacing only the selection', () => {
  const asns = paste('123\n456', { value: '1,old,9', start: 2, end: 5 })
  assert.equal(asns.prevented, true)
  assert.deepEqual(asns.events, ['input'])
  assert.deepEqual(asnBatch(asns.value), ['1', '123', '456', '9'])
  assert.deepEqual(ipBatch(paste('192.0.2.1\r\n192.0.2.2').value), ['192.0.2.1/32', '192.0.2.2/32'])
})

test('oversized batches are rejected intact and ordinary paste remains native', () => {
  assert.deepEqual(paste('123\r456', { value: 'old', maxlength: 6 }),
    { prevented: true, tooLong: true, value: 'old', events: [] })
  assert.equal(paste('123').prevented, false)
  assert.equal(paste('123\n456', { batchPaste: false }).prevented, false)
})
