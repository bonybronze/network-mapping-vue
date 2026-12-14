import test from 'node:test'
import assert from 'node:assert/strict'
import { canonicalIp, ipBatch, ipValues } from './ipEntries.js'

test('IP entry normalization supports IPv4/IPv6 addresses, CIDRs and mapped addresses', () => {
  for (const [input, expected] of [
    ['192.0.2.8', '192.0.2.8/32'], ['192.0.2.129/24', '192.0.2.0/24'], ['0.0.0.0/0', '0.0.0.0/0'],
    ['2001:DB8::1234/64', '2001:db8::/64'], ['2001:db8:0:0:0:0:0:1', '2001:db8::1/128'],
    ['::', '::/128'], ['::1/0', '::/0'], ['ffff:ffff:ffff:ffff:ffff:ffff:ffff:ffff/128', 'ffff:ffff:ffff:ffff:ffff:ffff:ffff:ffff/128'],
    ['::ffff:192.0.2.8', '192.0.2.8/32'], ['::ffff:192.0.2.129/120', '192.0.2.0/24'],
  ]) assert.equal(canonicalIp(input), expected, input)
  for (const input of ['1.2.3.999', '01.2.3.4', '1.2.3.4/33', '::/129', '2001:::1', '::1%eth0', 'example.com', 'https://192.0.2.8', '1.2.3.4/-1']) assert.equal(canonicalIp(input), null, input)
})
test('batch input is atomic and canonical duplicates are removed without dropping invalid saved entries', () => {
  assert.deepEqual(ipBatch('192.0.2.8,192.0.2.8/32\n2001:db8::/64'), ['192.0.2.8/32', '2001:db8::/64'])
  assert.equal(ipBatch('192.0.2.8,not-an-address'), null)
  assert.equal(ipBatch(''), null)
  assert.deepEqual(ipValues('bad 192.0.2.8 192.0.2.8/32'), ['bad', '192.0.2.8/32'])
})
