import { canonicalSearchField, commonHttpHeaderNames } from './searchFields.js'

const observedFields = new Set([
  'asn', 'country', 'protocol', 'service', 'source',
  'tls.mode', 'tls.version', 'tls.cipher', 'tls.self_signed',
  'os.family', 'os.distribution', 'os.version', 'os.confidence', 'os.status', 'os.score',
  'web.status', 'tech', 'product',
  'cdn', 'cdn.provider', 'cdn.kind', 'cdn.status',
  'http.header_name',
])
const relativeTimes = ['now-1h', 'now-24h', 'now-7d', 'now-30d']
const commonValues = new Map([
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
const displayLimit = 24

export function searchObservationField(field) {
  const canonical = canonicalSearchField(field)
  return observedFields.has(canonical) ? canonical : null
}

export function supportsSearchValues(field) {
  return Boolean(searchObservationField(field) || commonValues.has(field) || tagProperties.has(field))
}

export function quoteSearchValue(value, quote = '"') {
  return quote + value.replaceAll('\\', '\\\\').replaceAll(quote, `\\${quote}`) + quote
}

export function buildSearchValueSuggestions(query, context, observed, tags, { suppressOnExactMatch = false } = {}) {
  if (!context) return []
  const { start, end, operator, prefix, quote } = context
  const field = canonicalSearchField(context.field)
  const observedValues = observedFields.has(field) ? observed : []
  const tagProperty = tagProperties.get(field)
  const catalogValues = tagProperty ? tags.map((tag) => tag[tagProperty]) : []
  const candidates = [
    ...observedValues.map((value) => ({ value, observed: true })),
    ...catalogValues.map((value) => ({ value })),
    ...(commonValues.get(field) ?? []).map((value) => ({ value })),
  ]
  const suggestions = []
  const seen = new Set()
  const before = query.slice(0, start)
  const suffix = query.slice(end)
  const normalizedPrefix = prefix.toLowerCase()
  if (suppressOnExactMatch && normalizedPrefix && candidates.some(({ value }) => String(value ?? '').toLowerCase() === normalizedPrefix)) return []
  const separator = start === end && operator !== ':' && !/[\s(]$/.test(before) ? ' ' : ''
  for (const candidate of candidates) {
    if (candidate.value == null) continue
    const text = String(candidate.value)
    const key = text.toLowerCase()
    if (!text || !key.startsWith(normalizedPrefix) || seen.has(key)) continue
    seen.add(key)
    const needsQuote = quote || field === 'tag' || field === 'tag.category' || /[\s(),=!~<>"'\\]/.test(text)
    const literal = needsQuote ? quoteSearchValue(text, quote || '"') : text
    const value = before + separator + literal + suffix
    if (value === query) continue
    suggestions.push({ text, matchLength: prefix.length, value, observed: candidate.observed === true })
    if (suggestions.length === displayLimit) break
  }
  return suggestions
}
