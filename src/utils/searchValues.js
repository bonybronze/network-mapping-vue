import flagCountries from 'flag-icons/country.json' with { type: 'json' }
import { canonicalSearchField, commonHttpHeaderNames } from './searchFields.js'

const observedFields = new Set([
  'asn', 'org', 'country', 'protocol', 'service', 'source',
  'tls.mode', 'tls.version', 'tls.cipher', 'tls.self_signed',
  'os.family', 'os.distribution', 'os.version', 'os.confidence', 'os.status', 'os.score',
  'web.status', 'tech', 'product',
  'cdn', 'cdn.provider', 'cdn.kind', 'cdn.status',
  'http.header_name',
])
const commonAsns = [
  ['4134', 'China Telecom'],
  ['4837', 'China Unicom'],
  ['9808', 'China Mobile'],
  ['13335', 'Cloudflare, Inc.'],
  ['15169', 'Google LLC'],
  ['16509', 'Amazon.com, Inc.'],
  ['8075', 'Microsoft Corporation'],
  ['45102', 'Alibaba (US) Technology Co., Ltd.'],
  ['37963', 'Hangzhou Alibaba Advertising Co., Ltd.'],
  ['132203', 'Tencent Building, Kejizhongyi Avenue'],
  ['45090', 'Shenzhen Tencent Computer Systems Company Limited'],
  ['136907', 'Huawei Cloud Service'],
  ['14061', 'DigitalOcean, LLC'],
  ['24940', 'Hetzner Online GmbH'],
  ['16276', 'OVH SAS'],
  ['20473', 'The Constant Company, LLC'],
  ['63949', 'Akamai Connected Cloud'],
  ['20940', 'Akamai International B.V.'],
  ['54113', 'Fastly, Inc.'],
  ['32934', 'Meta Platforms, Inc.'],
]
const commonAsnOrgMap = new Map(commonAsns.map(([asn, org]) => [asn, org]))
const commonOrgAsnMap = new Map(commonAsns.map(([asn, org]) => [org.toLowerCase(), `AS${asn}`]))
const priorityCountries = [
  'CN', 'US', 'HK', 'TW', 'JP', 'KR', 'SG', 'DE', 'GB', 'FR',
  'NL', 'RU', 'CA', 'AU', 'IN', 'BR', 'VN', 'TH', 'ID', 'MY',
  'SE', 'CH', 'IT', 'ES',
]
const commonCountries = (() => {
  const seen = new Set(priorityCountries)
  const rest = Array.isArray(flagCountries)
    ? flagCountries
      .filter((item) => item?.iso && /^[a-z]{2}$/i.test(String(item.code || '')))
      .map((item) => String(item.code).toUpperCase())
      .filter((code) => !seen.has(code))
    : []
  return [...priorityCountries, ...rest]
})()
const relativeTimes = ['now-1h', 'now-24h', 'now-7d', 'now-30d']
const commonValues = new Map([
  ['asn', commonAsns.map(([asn]) => asn)],
  ['org', commonAsns.map(([, org]) => org)],
  ['country', commonCountries],
  ['protocol', ['tcp', 'udp']],
  ['service', [
    'http', 'https', 'ssh', 'dns', 'smtp', 'rdp', 'ftp', 'telnet',
    'mysql', 'postgresql', 'redis', 'mongodb', 'smb', 'vnc', 'ldap',
    'imap', 'pop3', 'snmp', 'ntp', 'mqtt', 'memcached', 'elasticsearch',
    'mssql', 'oracle', 'rtsp', 'sip', 'kerberos', 'winrm',
  ]],
  ['tech', [
    'nginx', 'apache', 'vue', 'react', 'jquery', 'iis', 'cloudflare',
    'tomcat', 'php', 'wordpress', 'spring', 'express', 'bootstrap', 'openresty', 'caddy',
  ]],
  ['scheme', ['https', 'http', 'http3', 'tls']],
  ['http.status', ['200', '301', '302', '400', '401', '403', '404', '500', '502', '503']],
  ['os.family', ['linux', 'windows', 'macos', 'freebsd', 'unix', 'android', 'ios']],
  ['os.confidence', ['high', 'medium', 'low']],
  ['os.status', ['identified', 'unknown']],
  ['web.status', ['identified', 'unknown']],
  ['tag.kind', ['info', 'malicious', 'benign']],
  ['tls.mode', ['direct', 'implicit', 'starttls']],
  ['tls.version', ['TLSv1.3', 'TLSv1.2', 'TLSv1.1', 'TLSv1.0']],
  ['tls.self_signed', ['true', 'false']],
  ['cdn', ['true', 'false']],
  ['cdn.kind', ['cdn', 'waf', 'edge_proxy', 'cloud_hosting']],
  ['cdn.status', ['confirmed', 'likely', 'suspected', 'expired', 'none', 'unknown']],
  ['http.header_name', commonHttpHeaderNames],
  ...['first_seen', 'last_seen', 'tls.not_before', 'tls.not_after'].map((field) => [field, relativeTimes]),
])
const tagProperties = new Map([['tag', 'name'], ['tag.id', 'id'], ['tag.category', 'category_name']])
const metadataFields = new Set(['asn', 'org', 'country'])
const displayLimit = 24
const regionDisplayNames = new Map()

function normalizeAsnKey(value) {
  return String(value ?? '').trim().replace(/^as/i, '')
}

export function countryDisplayName(code, locale = 'zh-CN') {
  const normalized = String(code ?? '').trim().toUpperCase()
  if (!/^[A-Z]{2}$/.test(normalized)) return ''
  const lang = locale || 'zh-CN'
  let formatter = regionDisplayNames.get(lang)
  if (formatter === undefined) {
    try {
      formatter = typeof Intl !== 'undefined' && typeof Intl.DisplayNames === 'function'
        ? new Intl.DisplayNames([lang], { type: 'region' })
        : null
    } catch {
      formatter = null
    }
    regionDisplayNames.set(lang, formatter)
  }
  if (!formatter) return ''
  try {
    const name = formatter.of(normalized)
    return name && name !== normalized ? name : ''
  } catch {
    return ''
  }
}

export function searchObservationField(field) {
  const canonical = canonicalSearchField(field)
  return observedFields.has(canonical) ? canonical : null
}

export function supportsSearchValues(field) {
  const canonical = canonicalSearchField(field)
  return Boolean(searchObservationField(canonical) || commonValues.has(canonical) || tagProperties.has(canonical))
}

export function quoteSearchValue(value, quote = '"') {
  return quote + value.replaceAll('\\', '\\\\').replaceAll(quote, `\\${quote}`) + quote
}

function resolveSuggestionMeta(field, text, observedLabels, locale) {
  if (field === 'asn') {
    const normalizedKey = normalizeAsnKey(text)
    const label = observedLabels?.[text]
      || observedLabels?.[normalizedKey]
      || observedLabels?.[`AS${normalizedKey}`]
      || observedLabels?.[`as${normalizedKey}`]
      || commonAsnOrgMap.get(normalizedKey)
      || ''
    return label ? { meta: label } : null
  }
  if (field === 'org') {
    const label = observedLabels?.[text] || commonOrgAsnMap.get(text.toLowerCase()) || ''
    return label ? { meta: label } : null
  }
  if (field === 'country') {
    const countryCode = /^[A-Z]{2}$/i.test(text) ? text.toUpperCase() : ''
    if (!countryCode) return null
    const meta = countryDisplayName(countryCode, locale)
    return meta ? { countryCode, meta } : { countryCode }
  }
  return null
}

export function buildSearchValueSuggestions(
  query,
  context,
  observed,
  tags,
  { suppressOnExactMatch = false, observedLabels = null, extraFallbackValues = [], locale = 'zh-CN' } = {},
) {
  if (!context) return []
  const { start, end, operator, prefix, quote } = context
  const field = canonicalSearchField(context.field)
  const observedValues = observedFields.has(field) ? observed : []
  const tagProperty = tagProperties.get(field)
  const catalogValues = tagProperty ? tags.map((tag) => tag[tagProperty]) : []
  const candidates = [
    ...observedValues.map((value) => ({ value, observed: true })),
    ...catalogValues.map((value) => ({ value })),
    ...extraFallbackValues.map((value) => ({ value })),
    ...(commonValues.get(field) ?? []).map((value) => ({ value })),
  ]
  const suggestions = []
  const seen = new Set()
  const before = query.slice(0, start)
  const suffix = query.slice(end)
  const normalizedPrefix = prefix.toLowerCase()
  const asnPrefix = field === 'asn' ? normalizeAsnKey(normalizedPrefix) : ''
  const findMatch = (key) => {
    if (!normalizedPrefix) return { matched: true, matchStart: 0, matchLength: 0 }
    if (key.startsWith(normalizedPrefix)) return { matched: true, matchStart: 0, matchLength: prefix.length }
    if (field === 'asn' && normalizedPrefix.startsWith('as') && normalizeAsnKey(key).startsWith(asnPrefix)) {
      return { matched: true, matchStart: 0, matchLength: asnPrefix.length }
    }
    if (field === 'org') {
      const index = key.indexOf(normalizedPrefix)
      if (index > 0) return { matched: true, matchStart: index, matchLength: prefix.length }
    }
    return { matched: false, matchStart: 0, matchLength: 0 }
  }
  if (suppressOnExactMatch && !metadataFields.has(field) && normalizedPrefix && candidates.some(({ value }) => {
    return String(value ?? '').toLowerCase() === normalizedPrefix
  })) return []
  const separator = start === end && operator !== ':' && !/[\s(]$/.test(before) ? ' ' : ''
  for (const candidate of candidates) {
    if (candidate.value == null) continue
    const text = String(candidate.value)
    const key = text.toLowerCase()
    const dedupeKey = field === 'asn' ? normalizeAsnKey(key) : key
    const match = findMatch(key)
    if (!text || !match.matched || seen.has(dedupeKey)) continue
    seen.add(dedupeKey)
    const needsQuote = quote || field === 'tag' || field === 'tag.category' || /[\s(),=!~<>"'\\]/.test(text)
    const literal = needsQuote ? quoteSearchValue(text, quote || '"') : text
    const value = before + separator + literal + suffix
    const extra = resolveSuggestionMeta(field, text, observedLabels, locale)
    if (value === query && !extra?.meta && !extra?.countryCode) continue
    const item = { text, matchLength: match.matchLength, value, observed: candidate.observed === true }
    if (match.matchStart > 0) item.matchStart = match.matchStart
    if (extra) Object.assign(item, extra)
    suggestions.push(item)
    if (suggestions.length === displayLimit) break
  }
  return suggestions
}
