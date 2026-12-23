import { i18n } from '../i18n/index.js'
i18n.global.locale.value = 'zh-CN'
import assert from 'node:assert/strict'
import test from 'node:test'
import {
  browserIconKey,
  browserIconUrl,
  deviceTypeLabel,
  formatBrowserLabel,
  formatDeviceTooltip,
  formatOsLabel,
  osIconKey,
  osIconUrl,
} from './clientDevice.js'

test('clientDevice helpers map icons, URLs, labels, and tooltips safely', () => {
  const device = {
    deviceType: 'mobile',
    deviceModel: 'iPhone',
    osName: 'iOS',
    osVersion: '17.4',
    osIcon: 'apple',
    browserName: 'Safari',
    browserVersion: '17.4',
    browserIcon: 'safari',
    summary: 'Safari 17.4 · iOS 17.4 (iPhone)',
  }
  assert.equal(osIconKey(device), 'apple')
  assert.equal(osIconUrl(device), '/assets/client-devices/os/apple.svg')
  assert.equal(browserIconKey(device), 'safari')
  assert.equal(browserIconUrl(device), '/assets/client-devices/browsers/safari.svg')
  assert.equal(deviceTypeLabel(device.deviceType), '移动端')
  assert.equal(formatOsLabel(device), 'iOS 17.4')
  assert.equal(formatBrowserLabel(device), 'Safari 17.4')
  assert.equal(
    formatDeviceTooltip(device, 'Mozilla/5.0 (iPhone...)'),
    'Safari 17.4 · iOS 17.4 (iPhone)\n移动端\nMozilla/5.0 (iPhone...)',
  )

  assert.equal(osIconUrl({ osName: 'Ubuntu', osIcon: 'linux' }), '/assets/client-devices/os/ubuntu.svg')
  assert.equal(osIconUrl({ osName: 'Linux', osIcon: 'linux' }), '/assets/client-devices/os/linux.svg')
})

test('unknown or missing device fields fall back cleanly', () => {
  assert.equal(osIconKey({ osIcon: 'not-real' }), 'unknown')
  assert.equal(osIconUrl({ osIcon: 'not-real' }), '/assets/client-devices/os/unknown.svg')
  assert.equal(browserIconKey({ browserIcon: 'not-real' }), 'unknown')
  assert.equal(browserIconUrl({ browserIcon: 'not-real' }), '/assets/client-devices/browsers/unknown.svg')
  assert.equal(deviceTypeLabel('unknown'), '')
  assert.equal(formatOsLabel({ osName: 'Unknown' }), '')
  assert.equal(formatBrowserLabel({ browserName: 'Unknown' }), '')
  assert.equal(formatDeviceTooltip(null, ''), '')
})
