import { tr } from '../i18n/index.js'

export const DO_NOT_SCAN_USER_TYPES = [
  { value: 'personal', get label() { return tr('个人') } },
  { value: 'enterprise', get label() { return tr('企业 / 组织') } },
  { value: 'isp', get label() { return tr('网络运营商 / ISP') } },
  { value: 'government_education', get label() { return tr('政府 / 教育机构') } },
  { value: 'security_researcher', get label() { return tr('安全研究人员') } },
  { value: 'other', get label() { return tr('其他') } },
]

export const DO_NOT_SCAN_STATUSES = [
  { value: 'pending', get label() { return tr('待审核') } },
  { value: 'approved', get label() { return tr('已通过') } },
  { value: 'rejected', get label() { return tr('已拒绝') } },
]

const VALID_USER_TYPE_SET = new Set(DO_NOT_SCAN_USER_TYPES.map(item => item.value))
const IPV4_PART = '(?:25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)'
const IPV4_REGEX = new RegExp(`^${IPV4_PART}(?:\\.${IPV4_PART}){3}$`)
const DOMAIN_REGEX = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i
const EMAIL_REGEX = /^[^\s@]+@[^\s@.]+\.[^\s@]+$/

export function userTypeLabel(value) {
  return DO_NOT_SCAN_USER_TYPES.find(item => item.value === value)?.label || value || '—'
}

export function requestStatusLabel(status) {
  return DO_NOT_SCAN_STATUSES.find(item => item.value === status)?.label || status || '—'
}

export function parseTargetLines(text) {
  if (!text) return []
  const seen = new Set()
  const items = []
  for (const part of String(text).split(/[\r\n,，;；]+/)) {
    const trimmed = part.trim()
    if (!trimmed || seen.has(trimmed)) continue
    seen.add(trimmed)
    items.push(trimmed)
  }
  return items
}

function isValidIpv6(address) {
  if (!address || !address.includes(':') || address.includes(':::')) return false
  const parts = address.split('::')
  if (parts.length > 2) return false
  const parseHalf = (segment) => {
    if (!segment) return []
    const groups = segment.split(':')
    const out = []
    for (let i = 0; i < groups.length; i += 1) {
      const g = groups[i]
      if (i === groups.length - 1 && g.includes('.')) {
        if (!IPV4_REGEX.test(g)) return null
        out.push('0', '0')
      } else if (/^[0-9a-fA-F]{1,4}$/.test(g)) {
        out.push(g)
      } else {
        return null
      }
    }
    return out
  }
  const left = parseHalf(parts[0])
  if (!left) return null
  if (parts.length === 1) return left.length === 8
  const right = parseHalf(parts[1])
  if (!right) return null
  return left.length + right.length < 8
}

export function isValidIpOrCidr(raw) {
  const value = String(raw || '').trim()
  if (!value) return false
  const slashIndex = value.indexOf('/')
  if (slashIndex === -1) {
    return IPV4_REGEX.test(value) || isValidIpv6(value)
  }
  const addr = value.slice(0, slashIndex)
  const prefixText = value.slice(slashIndex + 1)
  if (!/^\d+$/.test(prefixText)) return false
  const prefix = Number.parseInt(prefixText, 10)
  if (IPV4_REGEX.test(addr)) return prefix >= 16 && prefix <= 32
  if (isValidIpv6(addr)) return prefix >= 32 && prefix <= 128
  return false
}

export function isValidDomainTarget(raw) {
  let value = String(raw || '').trim().replace(/\.$/, '')
  if (!value) return false
  if (value.startsWith('*.')) {
    value = value.slice(2)
  }
  if (value.length > 253) return false
  if (IPV4_REGEX.test(value)) return false
  return DOMAIN_REGEX.test(value)
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function validateDoNotScanQuery({ id = '', contactEmail = '' } = {}) {
  const trimmedId = String(id).trim()
  if (!UUID_REGEX.test(trimmedId)) {
    return { valid: false, message: tr('请输入有效的申请编号（UUID 格式）') }
  }
  const trimmedEmail = String(contactEmail).trim()
  if (!trimmedEmail || trimmedEmail.length > 254 || !EMAIL_REGEX.test(trimmedEmail)) {
    return { valid: false, message: tr('请填写有效的联系邮箱') }
  }
  return {
    valid: true,
    message: '',
    payload: {
      id: trimmedId,
      contact_email: trimmedEmail,
    },
  }
}

export function validateDoNotScanForm({
  title = '',
  ipTargetsText = '',
  domainTargetsText = '',
  contactEmail = '',
  userType = '',
} = {}) {
  const trimmedTitle = String(title).trim()
  if (trimmedTitle.length < 2 || trimmedTitle.length > 120) {
    return { valid: false, message: tr('标题长度需在 2 到 120 个字符之间') }
  }

  const ipTargets = parseTargetLines(ipTargetsText)
  const domainTargets = parseTargetLines(domainTargetsText)
  if (ipTargets.length === 0 && domainTargets.length === 0) {
    return { valid: false, message: tr('请至少填写一个 IP/CIDR 或域名目标') }
  }
  if (ipTargets.length > 100) {
    return { valid: false, message: tr('单次提交的 IP/CIDR 目标不能超过 100 条') }
  }
  if (domainTargets.length > 100) {
    return { valid: false, message: tr('单次提交的域名目标不能超过 100 条') }
  }

  const invalidIp = ipTargets.find(item => !isValidIpOrCidr(item))
  if (invalidIp) {
    return { valid: false, message: tr('无效的 IP/CIDR：{0}', [invalidIp]) }
  }

  const invalidDomain = domainTargets.find(item => !isValidDomainTarget(item))
  if (invalidDomain) {
    return { valid: false, message: tr('无效的域名规则：{0}', [invalidDomain]) }
  }

  const trimmedEmail = String(contactEmail).trim()
  if (!trimmedEmail || trimmedEmail.length > 254 || !EMAIL_REGEX.test(trimmedEmail)) {
    return { valid: false, message: tr('请填写有效的联系邮箱') }
  }

  if (!VALID_USER_TYPE_SET.has(String(userType).trim())) {
    return { valid: false, message: tr('请选择有效的用户类型') }
  }

  return {
    valid: true,
    message: '',
    payload: {
      title: trimmedTitle,
      ip_targets: ipTargets,
      domain_targets: domainTargets,
      contact_email: trimmedEmail,
      user_type: String(userType).trim(),
    },
  }
}
