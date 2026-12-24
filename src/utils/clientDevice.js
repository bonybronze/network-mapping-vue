import { tr } from '../i18n/index.js'

export const OS_ICONS = new Set([
  'windows', 'apple', 'linux', 'ubuntu', 'debian', 'fedora', 'archlinux', 'freebsd', 'openbsd', 'netbsd',
  'android', 'harmonyos', 'chromeos', 'unknown',
])
export const BROWSER_ICONS = new Set([
  'chrome', 'edge', 'firefox', 'safari', 'opera', 'brave', 'vivaldi', 'samsung', 'wechat', 'terminal', 'bot', 'unknown',
])

const OS_NAME_ICON_OVERRIDES = {
  ubuntu: 'ubuntu',
  debian: 'debian',
  fedora: 'fedora',
  'arch linux': 'archlinux',
  freebsd: 'freebsd',
  openbsd: 'openbsd',
  netbsd: 'netbsd',
}

function assetBase() {
  return `${import.meta.env?.BASE_URL || '/'}assets/client-devices`
}

export function osIconKey(device) {
  const nameKey = typeof device?.osName === 'string' ? OS_NAME_ICON_OVERRIDES[device.osName.toLowerCase()] : null
  if (nameKey) return nameKey
  const key = typeof device?.osIcon === 'string' ? device.osIcon.toLowerCase() : 'unknown'
  return OS_ICONS.has(key) ? key : 'unknown'
}

export function browserIconKey(device) {
  const key = typeof device?.browserIcon === 'string' ? device.browserIcon.toLowerCase() : 'unknown'
  return BROWSER_ICONS.has(key) ? key : 'unknown'
}

export function osIconUrl(device) {
  return `${assetBase()}/os/${osIconKey(device)}.svg`
}

export function browserIconUrl(device) {
  return `${assetBase()}/browsers/${browserIconKey(device)}.svg`
}

export function fallbackOsIconUrl() {
  return `${assetBase()}/os/unknown.svg`
}

export function fallbackBrowserIconUrl() {
  return `${assetBase()}/browsers/unknown.svg`
}

export function deviceTypeLabel(type) {
  return ({
    desktop: tr('桌面端'),
    mobile: tr('移动端'),
    tablet: tr('平板'),
    cli: tr('命令行'),
    bot: tr('自动化'),
  })[type] || ''
}

export function formatBrowserLabel(device) {
  if (!device?.browserName || device.browserName === 'Unknown') return ''
  return device.browserVersion ? `${device.browserName} ${device.browserVersion}` : device.browserName
}

export function formatOsLabel(device) {
  if (!device?.osName || device.osName === 'Unknown') return ''
  return device.osVersion ? `${device.osName} ${device.osVersion}` : device.osName
}

export function formatDeviceTooltip(device, userAgent = '') {
  const parts = []
  if (device?.summary && device.summary !== '未知设备') {
    parts.push(device.summary)
  }
  const typeLabel = deviceTypeLabel(device?.deviceType)
  if (typeLabel) parts.push(typeLabel)
  if (userAgent) parts.push(userAgent)
  return parts.join('\n')
}
