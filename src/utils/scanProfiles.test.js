import assert from 'node:assert/strict'
import test from 'node:test'
import { i18n } from '../i18n/index.js'
import {
  BUILTIN_DEFAULTABLE_PROFILES,
  buildPipelineSummary,
  customProfileId,
  customProfileValue,
  isCustomProfileValue,
  protocolTypeLabel,
  scanProfileLabel
} from './scanProfiles.js'

test('unified scan profile labels cover built-in, mixed, internal DNS, and custom modes', () => {
  i18n.global.locale.value = 'zh-CN'
  assert.deepEqual(
    BUILTIN_DEFAULTABLE_PROFILES.map(item => item.value),
    ['full_scan', 'vulnerability_scan', 'port_only', 'service_inventory']
  )
  assert.equal(scanProfileLabel('full_scan'), '全部')
  assert.equal(scanProfileLabel('vulnerability_scan'), '漏洞扫描')
  assert.equal(scanProfileLabel('port_only'), '仅端口')
  assert.equal(scanProfileLabel('service_inventory'), '服务识别')
  assert.equal(
    scanProfileLabel('service_inventory', { scanPlan: { udp_inventory: { ports: '53' } } }),
    '服务识别 (TCP+UDP)'
  )
  assert.equal(
    scanProfileLabel('full_scan', { scanPlan: { udp_inventory: { ports: '53' } } }),
    '全部 (TCP+UDP)'
  )
  assert.equal(scanProfileLabel('dns_enum', { isDnsTask: true }), 'DNS 子域枚举')
  assert.equal(scanProfileLabel('dns_cdn_probe', { isDnsTask: true }), 'DNS CDN 探测')
  assert.equal(
    scanProfileLabel(customProfileValue('web-fast'), {
      customProfiles: [{ id: 'web-fast', name: 'Web 资产快扫' }]
    }),
    'Web 资产快扫'
  )
  assert.equal(isCustomProfileValue('custom:web-fast'), true)
  assert.equal(customProfileId('custom:web-fast'), 'web-fast')
  assert.equal(protocolTypeLabel('both'), 'TCP + UDP')
})

test('pipeline summary reflects scanner stages and server-side async derivation accurately', () => {
  i18n.global.locale.value = 'zh-CN'
  const portOnly = buildPipelineSummary({ profile: 'port_only' })
  assert.deepEqual(portOnly.scanner, ['Masscan TCP 端口发现'])
  assert.deepEqual(portOnly.derived, [])

  const mixedFull = buildPipelineSummary({
    profile: 'full_scan',
    hasTcp: true,
    hasUdp: true,
    tcpSelectedCount: 2,
    tcpTotalCount: 41,
    udpSelectedCount: 3,
    webContentEnabled: true
  })
  assert.equal(mixedFull.scanner.length, 4)
  assert.equal(mixedFull.derived.length, 1)
})
