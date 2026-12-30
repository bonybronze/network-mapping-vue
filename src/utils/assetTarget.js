const IPV4_SEGMENT = '(?:25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)'
const IPV4_REGEX = new RegExp(`^${IPV4_SEGMENT}(?:\\.${IPV4_SEGMENT}){3}$`)
const DOMAIN_LABEL_REGEX = /^(?!-)[a-z0-9-]{1,63}(?<!-)$/i

export function isIpLiteral(value) {
  const raw = String(value || '').trim().replace(/^\[|\]$/g, '')
  if (!raw) return false
  if (IPV4_REGEX.test(raw)) return true
  if (!raw.includes(':')) return false
  // Lightweight IPv6 literal check (hex groups, :: compression, optional IPv4 tail)
  if (!/^[0-9a-f:.]+$/i.test(raw)) return false
  const parts = raw.split('::')
  if (parts.length > 2) return false
  const groups = raw.split(':').filter((part) => part.length > 0)
  return groups.length >= 1 && groups.length <= 8
}

export function normalizeDomainTarget(value) {
  let raw = String(value || '').trim()
  if (!raw) return ''
  // Allow pasting a full URL like https://example.com:8443/path
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)) {
    try {
      raw = new URL(raw).hostname
    } catch {
      return ''
    }
  } else {
    raw = raw.split('/')[0].split('?')[0].split('#')[0]
    if (raw.includes(':') && !raw.startsWith('[')) {
      const hostPart = raw.split(':')[0]
      if (hostPart && !isIpLiteral(raw)) raw = hostPart
    }
  }
  const cleaned = raw.replace(/^\[|\]$/g, '').replace(/\.+$/, '').toLowerCase()
  if (!cleaned || cleaned.length > 253 || isIpLiteral(cleaned)) return ''
  if (!cleaned.includes('.')) return ''
  const labels = cleaned.split('.')
  if (labels.some((label) => !DOMAIN_LABEL_REGEX.test(label))) return ''
  return cleaned
}

export function assetUrlForIp(ip) {
  const value = String(ip || '').trim()
  return value ? `/asset.html?ip=${encodeURIComponent(value)}` : '/asset.html'
}

export function assetUrlForDomain(domain) {
  const value = normalizeDomainTarget(domain) || String(domain || '').trim().replace(/\.+$/, '').toLowerCase()
  return value ? `/asset.html?domain=${encodeURIComponent(value)}` : '/asset.html'
}

export function parseAssetLookupTarget(input) {
  const trimmed = String(input || '').trim()
  if (!trimmed) return null

  const unwrapped = trimmed.replace(/^\[|\]$/g, '')
  if (isIpLiteral(unwrapped)) {
    return {
      kind: 'ip',
      value: unwrapped,
      url: assetUrlForIp(unwrapped),
    }
  }

  // Handle http(s)://192.0.2.1:8080/path pasted into the lookup box
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)) {
    try {
      const hostname = new URL(trimmed).hostname.replace(/^\[|\]$/g, '')
      if (isIpLiteral(hostname)) {
        return { kind: 'ip', value: hostname, url: assetUrlForIp(hostname) }
      }
    } catch {
      // Fall through to domain parsing
    }
  }

  const domain = normalizeDomainTarget(trimmed)
  if (domain) {
    return {
      kind: 'domain',
      value: domain,
      url: assetUrlForDomain(domain),
    }
  }

  return null
}

export function resolveAssetEntryMode(search = '') {
  const params = new URLSearchParams(search)
  const domain = params.get('domain')?.trim()
  const ip = params.get('ip')?.trim()
  if (domain) return 'domain'
  if (ip) return 'ip'
  if (params.has('domain')) return 'domain'
  return 'ip'
}
