import assert from 'node:assert/strict'
import test from 'node:test'
import { i18n } from '../i18n/index.js'
import {
  isValidDomainTarget,
  isValidIpOrCidr,
  parseTargetLines,
  requestStatusLabel,
  userTypeLabel,
  validateDoNotScanForm,
  validateDoNotScanQuery,
} from './doNotScan.js'

test('parses and validates IPv4, IPv6, CIDR and domain targets', () => {
  assert.deepEqual(
    parseTargetLines('192.0.2.1\n192.0.2.0/24, 2001:db8::/48\n192.0.2.1'),
    ['192.0.2.1', '192.0.2.0/24', '2001:db8::/48'],
  )

  for (const valid of ['192.0.2.1', '192.0.2.0/24', '198.51.0.0/16', '2001:db8::1', '2001:db8::/32', '2001:db8::/48', '::1/128']) {
    assert.equal(isValidIpOrCidr(valid), true, valid)
  }
  for (const invalid of ['', '0.0.0.0/0', '198.51.0.0/15', '::/0', '2001:db8::/31', '999.1.1.1', '192.0.2.1/33', '2001:db8::/129', 'example.com']) {
    assert.equal(isValidIpOrCidr(invalid), false, invalid)
  }

  for (const valid of ['example.com', 'sub.example.org', '*.internal.example.com', 'EXAMPLE.NET.']) {
    assert.equal(isValidDomainTarget(valid), true, valid)
  }
  for (const invalid of ['', '*', '*.com', 'https://example.com', '192.0.2.1', 'bad domain']) {
    assert.equal(isValidDomainTarget(invalid), false, invalid)
  }
})

test('validates Do Not Scan form fields and builds request payload', () => {
  const previous = i18n.global.locale.value
  try {
    i18n.global.locale.value = 'zh-CN'
    const ok = validateDoNotScanForm({
      title: '生产网段排除申请',
      ipTargetsText: '198.51.100.0/24\n2001:db8:1::/48',
      domainTargetsText: 'example.com\n*.corp.example.com',
      contactEmail: 'security@example.com',
      userType: 'enterprise',
    })
    assert.equal(ok.valid, true)
    assert.deepEqual(ok.payload, {
      title: '生产网段排除申请',
      ip_targets: ['198.51.100.0/24', '2001:db8:1::/48'],
      domain_targets: ['example.com', '*.corp.example.com'],
      contact_email: 'security@example.com',
      user_type: 'enterprise',
    })

    assert.equal(validateDoNotScanForm({
      title: '缺少目标',
      ipTargetsText: '',
      domainTargetsText: '',
      contactEmail: 'security@example.com',
      userType: 'enterprise',
    }).valid, false)

    assert.equal(validateDoNotScanForm({
      title: '错误邮箱',
      ipTargetsText: '192.0.2.1',
      domainTargetsText: '',
      contactEmail: 'bad-email',
      userType: 'personal',
    }).valid, false)

    assert.equal(userTypeLabel('enterprise'), '企业 / 组织')
    assert.equal(requestStatusLabel('pending'), '待审核')
    i18n.global.locale.value = 'en'
    assert.equal(userTypeLabel('enterprise'), 'Enterprise / Organization')
    assert.equal(requestStatusLabel('pending'), 'Awaiting review')
  } finally {
    i18n.global.locale.value = previous
  }
})

test('validates Do Not Scan public query inputs', () => {
  const ok = validateDoNotScanQuery({
    id: '019c0000-0000-7000-8000-000000000001',
    contactEmail: 'security@example.com',
  })
  assert.equal(ok.valid, true)
  assert.deepEqual(ok.payload, {
    id: '019c0000-0000-7000-8000-000000000001',
    contact_email: 'security@example.com',
  })

  assert.equal(validateDoNotScanQuery({ id: 'not-a-uuid', contactEmail: 'security@example.com' }).valid, false)
  assert.equal(validateDoNotScanQuery({ id: '019c0000-0000-7000-8000-000000000001', contactEmail: 'bad' }).valid, false)
})
