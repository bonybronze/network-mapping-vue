const IPV4_SEGMENT = '(?:25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)'
const IPV4_REGEX = new RegExp(`^${IPV4_SEGMENT}(?:\\.${IPV4_SEGMENT}){3}$`)
const IPV4_PORT_REGEX = new RegExp(`^(${IPV4_SEGMENT}(?:\\.${IPV4_SEGMENT}){3}):(\\d{1,5})$`)
const BRACKET_IPV6_PORT_REGEX = /^\[([^\]]+)\]:(\d{1,5})$/
const IPV6_HEX_GROUP_REGEX = /^[0-9a-f]{1,4}$/i
// Allow DNS labels with leading/internal underscores (e.g. _dmarc.example.com, _sip._tcp.example.com).
const DOMAIN_LABEL_REGEX = /^(?!-)[a-z0-9_](?:[a-z0-9_-]{0,61}[a-z0-9_])?$/i

function validPort(portStr) {
  const num = Number(portStr)
  return Number.isInteger(num) && num >= 1 && num <= 65535
}

function isIpv6Literal(raw) {
  if (!raw || !raw.includes(':') || raw.includes(':::')) return false
  if (!/^[0-9a-f:.]+$/i.test(raw)) return false
  const halves = raw.split('::')
  if (halves.length > 2) return false

  const hasCompression = halves.length === 2
  const left = halves[0] ? halves[0].split(':') : []
  const right = hasCompression && halves[1] ? halves[1].split(':') : []
  if (left.some((g) => g.length === 0) || right.some((g) => g.length === 0)) return false

  const validateSide = (groups, allowIpv4Tail) => {
    let count = 0
    for (let i = 0; i < groups.length; i += 1) {
      const group = groups[i]
      if (group.includes('.')) {
        if (!allowIpv4Tail || i !== groups.length - 1 || !IPV4_REGEX.test(group)) return -1
        count += 2
      } else if (IPV6_HEX_GROUP_REGEX.test(group)) {
        count += 1
      } else {
        return -1
      }
    }
    return count
  }

  const leftCount = validateSide(left, !hasCompression)
  if (leftCount < 0) return false
  const rightCount = validateSide(right, true)
  if (rightCount < 0) return false

  const total = leftCount + rightCount
  return hasCompression ? total < 8 : total === 8
}

export function isIpLiteral(value) {
  let raw = String(value || '').trim()
  if (!raw) return false
  if (raw.startsWith('[') && raw.endsWith(']')) {
    raw = raw.slice(1, -1)
    return isIpv6Literal(raw)
  }
  if (IPV4_REGEX.test(raw)) return true
  return isIpv6Literal(raw)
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

  if (isIpLiteral(trimmed)) {
    const ip = trimmed.startsWith('[') && trimmed.endsWith(']') ? trimmed.slice(1, -1) : trimmed
    return {
      kind: 'ip',
      value: ip,
      url: assetUrlForIp(ip),
    }
  }

  // Handle bare ipv4:port or [ipv6]:port pasted into the lookup box
  const ipv4Port = trimmed.match(IPV4_PORT_REGEX)
  if (ipv4Port && validPort(ipv4Port[2])) {
    return {
      kind: 'ip',
      value: ipv4Port[1],
      url: assetUrlForIp(ipv4Port[1]),
    }
  }
  const ipv6Port = trimmed.match(BRACKET_IPV6_PORT_REGEX)
  if (ipv6Port && validPort(ipv6Port[2]) && isIpv6Literal(ipv6Port[1])) {
    return {
      kind: 'ip',
      value: ipv6Port[1],
      url: assetUrlForIp(ipv6Port[1]),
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
