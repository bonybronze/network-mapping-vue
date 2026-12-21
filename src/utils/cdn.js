import { tr } from '../i18n/index.js'

export const CDN_DEDICATED_ASNS = new Set([
  '13335', '209242', // Cloudflare
  '54113',           // Fastly
  '20940', '16625', '16702', // Akamai
  '19551',           // Imperva
  '30148',           // Sucuri
  '200325',          // Bunny
  '199524',          // Gcore
])

export function isCdnDedicatedAsn(value) {
  const digits = String(value ?? '').trim().replace(/^as/i, '')
  return CDN_DEDICATED_ASNS.has(digits)
}

export function cdnDedicatedAsnsInList(values) {
  return (values || [])
    .map(v => String(v ?? '').trim().replace(/^as/i, ''))
    .filter(v => CDN_DEDICATED_ASNS.has(v))
}

export function isCdnHit(cdn) {
  if (!cdn || typeof cdn !== 'object') return false
  return Boolean(cdn.is_cdn) && ['confirmed', 'likely'].includes(cdn.status)
}

export function cdnStatusLabel(status) {
  switch (status) {
    case 'confirmed': return tr('已确认')
    case 'likely': return tr('很可能')
    case 'suspected': return tr('疑似')
    case 'expired': return tr('已过期')
    case 'unknown': return tr('证据不足')
    case 'none': return tr('非 CDN')
    default: return status || '-'
  }
}

export function cdnStatusBadgeClass(status) {
  switch (status) {
    case 'confirmed': return 'badge-warning'
    case 'likely': return 'badge-info'
    case 'suspected': return 'badge-ghost'
    case 'expired': return 'badge-ghost'
    default: return 'badge-outline'
  }
}

export function cdnKindLabel(kind) {
  switch (kind) {
    case 'cdn': return 'CDN'
    case 'waf': return tr('云 WAF')
    case 'edge_proxy': return tr('边缘代理')
    case 'cloud_hosting': return tr('通用云托管')
    default: return kind || '-'
  }
}

export function cdnSignalLabel(signal) {
  switch (signal) {
    case 'ip_range': return tr('官方 IP 段')
    case 'asn': return 'ASN'
    case 'cname_suffix': return tr('CNAME 后缀')
    case 'header': return tr('HTTP 响应头')
    case 'body': return tr('响应正文')
    case 'tls_name': return tr('TLS 证书名称')
    case 'tls_issuer': return tr('TLS 签发者')
    case 'ip_reverse_hint': return tr('IP 反向沉淀')
    case 'geo_dispersion': return tr('多视角 DNS 离散')
    case 'port_profile': return tr('端口画像')
    default: return signal || '-'
  }
}

export function cdnStrengthLabel(strength) {
  switch (strength) {
    case 'strong': return tr('强')
    case 'medium': return tr('中')
    case 'weak': return tr('弱')
    default: return strength || '-'
  }
}

export function cdnFrontingLabel(fronting) {
  switch (fronting) {
    case 'full': return tr('全部接入')
    case 'partial': return tr('部分接入')
    case 'none': return ''
    default: return ''
  }
}

export function cdnSummaryText(cdn) {
  if (!cdn || !cdn.provider) return ''
  const parts = [cdn.provider]
  if (cdn.status) parts.push(cdnStatusLabel(cdn.status))
  if (cdn.layered) parts.push(tr('多层链路'))
  if (cdn.conflict) parts.push(tr('证据冲突'))
  return parts.join(' · ')
}
