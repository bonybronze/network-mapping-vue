import assert from 'node:assert/strict'
import test from 'node:test'
import {
  assetUrlForDomain,
  assetUrlForIp,
  isIpLiteral,
  normalizeDomainTarget,
  parseAssetLookupTarget,
  resolveAssetEntryMode,
} from './assetTarget.js'

test('isIpLiteral detects IPv4 and IPv6 addresses while rejecting domains', () => {
  assert.equal(isIpLiteral('192.0.2.1'), true)
  assert.equal(isIpLiteral('2001:db8::1'), true)
  assert.equal(isIpLiteral('[2001:db8::1]'), true)
  assert.equal(isIpLiteral('example.com'), false)
  assert.equal(isIpLiteral('999.0.0.1'), false)
})

test('normalizeDomainTarget canonicalizes hostnames and URLs', () => {
  assert.equal(normalizeDomainTarget('  API.Example.COM. '), 'api.example.com')
  assert.equal(normalizeDomainTarget('https://Sub.Example.org:8443/login?a=1'), 'sub.example.org')
  assert.equal(normalizeDomainTarget('example.com:443'), 'example.com')
  assert.equal(normalizeDomainTarget('192.0.2.1'), '')
  assert.equal(normalizeDomainTarget('not a domain'), '')
})

test('parseAssetLookupTarget routes IP and domain inputs to the right asset URL', () => {
  assert.deepEqual(parseAssetLookupTarget('192.0.2.1'), {
    kind: 'ip',
    value: '192.0.2.1',
    url: '/asset.html?ip=192.0.2.1',
  })
  assert.deepEqual(parseAssetLookupTarget('https://[2001:db8::1]:8443/app'), {
    kind: 'ip',
    value: '2001:db8::1',
    url: '/asset.html?ip=2001%3Adb8%3A%3A1',
  })
  assert.deepEqual(parseAssetLookupTarget('WWW.Example.COM.'), {
    kind: 'domain',
    value: 'www.example.com',
    url: '/asset.html?domain=www.example.com',
  })
  assert.equal(parseAssetLookupTarget(''), null)
})

test('resolveAssetEntryMode chooses domain or ip mode cleanly', () => {
  assert.equal(resolveAssetEntryMode('?domain=example.com'), 'domain')
  assert.equal(resolveAssetEntryMode('?ip=192.0.2.1'), 'ip')
  assert.equal(resolveAssetEntryMode('?domain='), 'domain')
  assert.equal(resolveAssetEntryMode(''), 'ip')
  assert.equal(assetUrlForIp('192.0.2.1'), '/asset.html?ip=192.0.2.1')
  assert.equal(assetUrlForDomain('Example.COM.'), '/asset.html?domain=example.com')
})
