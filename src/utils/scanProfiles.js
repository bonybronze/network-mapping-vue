import { tr } from '../i18n/index.js'

export const CUSTOM_PROFILE_PREFIX = 'custom:'

export const BUILTIN_DEFAULTABLE_PROFILES = [
  {
    value: 'full_scan',
    get title() { return tr('全部') },
    get description() { return tr('依次执行端口发现、必需服务识别与 Nuclei 漏洞扫描，全面采集资产与漏洞。') },
    get domainDescription() { return tr('先解析域名，再对授权范围内的解析地址执行端口发现、必需服务识别与漏洞扫描。') },
    supportsTransportChoice: true,
    supportsWebContent: true
  },
  {
    value: 'vulnerability_scan',
    get title() { return tr('漏洞扫描') },
    get description() { return tr('发现开放端口并尝试识别服务，再使用扫描节点审核过的 Nuclei 模板检测漏洞。') },
    get domainDescription() { return tr('先查询并归档 DNS 记录，再对授权范围内的解析地址执行端口发现与漏洞扫描。') },
    supportsTransportChoice: false,
    supportsWebContent: true
  },
  {
    value: 'port_only',
    get title() { return tr('仅端口') },
    get description() { return tr('只发现开放端口，不启动服务识别或漏洞扫描。') },
    get domainDescription() { return tr('先解析域名，再对授权范围内的解析地址发现开放端口。') },
    supportsTransportChoice: false,
    supportsWebContent: false
  },
  {
    value: 'service_inventory',
    get title() { return tr('服务识别') },
    get description() { return tr('发现开放端口并完成服务识别（支持 TCP / UDP / 混合），不执行漏洞扫描。') },
    get domainDescription() { return tr('先解析域名，再对授权范围内的解析地址发现端口并识别服务。') },
    supportsTransportChoice: true,
    supportsWebContent: true
  }
]

export const DNS_ONLY_PROFILE = {
  value: 'dns_records',
  get title() { return tr('仅 DNS') },
  get description() { return tr('只查询并归档 DNS 记录，不扫描解析地址。') },
  domainOnly: true,
  supportsTransportChoice: false,
  supportsWebContent: false
}

export const DOMAIN_PROBE_PROFILE = {
  value: 'domain_probe',
  get title() { return tr('域名直连探测') },
  get description() { return tr('先解析域名，再以域名作为 TLS SNI 与 HTTP Host 直连目标 IP，采集虚拟主机与 CDN 站点的证书、标题、图标、JS 与技术栈。') },
  domainOnly: true,
  supportsTransportChoice: false,
  supportsWebContent: true
}

export const UDP_ONLY_PROFILE = {
  value: 'udp_inventory',
  get title() { return tr('UDP 服务识别') },
  get description() { return tr('向目标 UDP 端口发送最小发现请求，超时不判定端口状态。') },
  ipOnly: true,
  supportsTransportChoice: false,
  supportsWebContent: false
}

export function isCustomProfileValue(value) {
  return typeof value === 'string' && value.startsWith(CUSTOM_PROFILE_PREFIX)
}

export function customProfileId(value) {
  return isCustomProfileValue(value) ? value.slice(CUSTOM_PROFILE_PREFIX.length) : ''
}

export function customProfileValue(id) {
  return `${CUSTOM_PROFILE_PREFIX}${id}`
}

export function protocolTypeLabel(type) {
  if (type === 'udp') return 'UDP'
  if (type === 'both') return 'TCP + UDP'
  return 'TCP'
}

export function serviceCategoryLabel(category) {
  const labels = {
    get web() { return tr('Web 与代理') },
    get database() { return tr('数据库与缓存') },
    get messaging() { return tr('消息与中间件') },
    get remote() { return tr('远程与文件') },
    get mail() { return tr('邮件服务') },
    get network() { return tr('网络与目录') },
    get industrial() { return tr('工业控制') }
  }
  return labels[category] || category
}

export function scanProfileLabel(profile, options = {}) {
  const { isDnsTask = false, scanPlan = null, customProfiles = [] } = options
  if (isCustomProfileValue(profile)) {
    const id = customProfileId(profile)
    const found = customProfiles.find(item => item.id === id)
    if (found?.name) return found.name
  }
  if (isDnsTask) {
    const dnsLabels = {
      get full_scan() { return tr('域名解析 + 全部') },
      get vulnerability_scan() { return tr('域名解析 + 漏洞扫描') },
      get port_only() { return tr('域名解析 + 仅端口') },
      get service_inventory() { return tr('域名解析 + 服务识别') },
      get dns_records() { return tr('仅 DNS') },
      get domain_probe() { return tr('域名直连探测') },
      get dns_enum() { return tr('DNS 子域枚举') },
      get dns_cdn_probe() { return tr('DNS CDN 探测') }
    }
    return dnsLabels[profile] || tr('DNS 记录查询')
  }
  const hasMixedUdp = Boolean(scanPlan?.udp_inventory)
  if (profile === 'service_inventory' && hasMixedUdp) {
    return tr('服务识别 (TCP+UDP)')
  }
  if (profile === 'full_scan' && hasMixedUdp) {
    return tr('全部 (TCP+UDP)')
  }
  const ipLabels = {
    get full_scan() { return tr('全部') },
    get vulnerability_scan() { return tr('漏洞扫描') },
    get service_inventory() { return tr('服务识别') },
    get udp_inventory() { return tr('UDP 服务识别') },
    get udp_passive() { return tr('UDP 被动识别') },
    get port_only() { return tr('仅端口') },
    get legacy() { return tr('兼容模式') },
    get dns_records() { return tr('仅 DNS') },
    get domain_probe() { return tr('域名直连探测') },
    get dns_enum() { return tr('DNS 子域枚举') },
    get dns_cdn_probe() { return tr('DNS CDN 探测') }
  }
  return ipLabels[profile] || tr('端口扫描')
}

export function buildPipelineSummary({
  isDnsTask = false,
  profile = 'port_only',
  hasTcp = true,
  hasUdp = false,
  tcpSelectedCount = 0,
  tcpTotalCount = 0,
  udpSelectedCount = 0,
  webContentEnabled = false,
  dnsResolverCount = 0
} = {}) {
  const stages = []
  if (isDnsTask) {
    stages.push(dnsResolverCount > 0
      ? tr('DNS 查询（{0} 台解析器）', [dnsResolverCount])
      : tr('DNS 查询'))
    if (profile === 'dns_records') {
      return { scanner: stages, derived: [] }
    }
    if (profile === 'domain_probe') {
      stages.push(tr('分层端口/CDN 策略 → SNI+Host 直连探测'))
      if (webContentEnabled) stages.push(tr('网页抓取（落地页 / Favicon / JS）'))
      return {
        scanner: stages,
        derived: [tr('服务端派生：domain_endpoint 资产 / Web 技术栈 / 联合 CDN 识别')]
      }
    }
    stages.push(tr('授权 CIDR 过滤 → IP 子任务'))
  }
  if (profile === 'udp_inventory' || (hasUdp && !hasTcp)) {
    stages.push(tr('UDP 服务发现（{0} 种协议）', [udpSelectedCount]))
    return { scanner: stages, derived: [tr('服务端派生：产品识别')] }
  }
  stages.push(tr('Masscan TCP 端口发现'))
  if (profile === 'port_only') {
    return { scanner: stages, derived: [] }
  }
  if (hasTcp) {
    const tcpText = tcpSelectedCount > 0 && tcpSelectedCount < tcpTotalCount
      ? tr('TCP 服务识别（已选 {0}/{1}）', [tcpSelectedCount, tcpTotalCount])
      : tr('TCP 自动服务识别（{0} 种）', [tcpTotalCount])
    stages.push(webContentEnabled ? `${tcpText} + ${tr('网页抓取')}` : tcpText)
  }
  if (hasUdp) {
    stages.push(tr('UDP 服务发现（{0} 种协议）', [udpSelectedCount]))
  }
  if (profile === 'vulnerability_scan' || profile === 'full_scan') {
    stages.push(tr('Nuclei 漏洞检测'))
  }
  return {
    scanner: stages,
    derived: [tr('服务端异步派生：OS / Web 技术栈 / 产品识别')]
  }
}
