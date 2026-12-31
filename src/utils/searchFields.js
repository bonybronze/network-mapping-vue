// Canonical field names and aliases mirror Field::parse in the server DSL.
const descriptions = new Map([
  ['ip', 'IP 地址'],
  ['domain', '域名'],
  ['domain.suffix', '域名后缀'],
  ['asn', '自治系统编号'],
  ['isp', '网络运营商'],
  ['org', '自治系统组织'],
  ['country', '国家或地区代码'],
  ['city', '城市'],
  ['tag', '资产标签'],
  ['tag.id', '标签 ID'],
  ['tag.kind', '标签类型'],
  ['tag.category', '标签分类'],
  ['port', '端口'],
  ['protocol', '协议'],
  ['service', '服务'],
  ['product', '服务产品'],
  ['jarm', 'JARM 指纹'],
  ['ja3s', 'JA3S 指纹'],
  ['banner', '服务响应'],
  ['os.family', '操作系统家族'],
  ['os.distribution', '操作系统发行版'],
  ['os.version', '操作系统版本'],
  ['os.confidence', '系统识别置信度'],
  ['os.status', '系统识别状态'],
  ['os.score', '系统识别评分'],
  ['tech', '技术栈'],
  ['web.status', 'Web 识别状态'],
  ['cdn', '是否 CDN 边缘'],
  ['cdn.provider', 'CDN 厂商'],
  ['cdn.kind', 'CDN 类型'],
  ['cdn.status', 'CDN 判定状态'],
  ['title', '网页标题'],
  ['http.status', 'HTTP 状态码'],
  ['http.host', 'HTTP 主机头'],
  ['http.body', 'HTTP 响应正文'],
  ['http.header', 'HTTP 响应头'],
  ['http.header_name', 'HTTP 响应头名称'],
  ['icon_md5', '网站图标 MD5'],
  ['js_name', 'JavaScript 路径'],
  ['js_md5', 'JavaScript 文件 MD5'],
  ['sni', 'TLS SNI 主机名'],
  ['scheme', '协议方案'],
  ['cert', 'TLS 证书综合匹配'],
  ['tls.mode', 'TLS 连接模式'],
  ['tls.version', 'TLS 版本'],
  ['tls.cipher', 'TLS 密码套件'],
  ['tls.subject', '证书主体'],
  ['tls.issuer', '证书签发者'],
  ['tls.san', '证书备用名称'],
  ['tls.serial', '证书序列号'],
  ['tls.not_before', '证书生效时间'],
  ['tls.not_after', '证书到期时间'],
  ['tls.fingerprint', '证书 SHA-256 指纹'],
  ['tls.self_signed', '是否自签名证书'],
  ['source', '来源'],
  ['scanner', '扫描器'],
  ['first_seen', '首次发现'],
  ['last_seen', '最近发现'],
])
const aliases = new Map([
  ['network', 'ip'], ['dns.domain', 'domain'], ['domain_suffix', 'domain.suffix'],
  ['as_org', 'org'], ['country_code', 'country'], ['city_name', 'city'],
  ...['family', 'distribution', 'version', 'confidence', 'status', 'score'].map((name) => [`service.os.${name}`, `os.${name}`]),
  ['web.tech', 'tech'], ['http.title', 'title'],
  ['http_status', 'http.status'], ['status_code', 'http.status'], ['http.status_code', 'http.status'],
  ['http_host', 'http.host'], ['http_body', 'http.body'],
  ['header', 'http.header'], ['http_header', 'http.header'],
  ['header_name', 'http.header_name'], ['http_header_name', 'http.header_name'],
  ['cdn.is_cdn', 'cdn'], ['cdn_flag', 'cdn'],
  ['icon', 'icon_md5'], ['web.icon', 'icon_md5'], ['js.name', 'js_name'], ['js.md5', 'js_md5'],
  ['tls.sni', 'sni'], ['tls.cert', 'cert'],
  ['tls.cipher_suite', 'tls.cipher'], ['tls_subject', 'tls.subject'], ['tls.names', 'tls.san'],
  ['tls.serial_number', 'tls.serial'], ['tls.fingerprint_sha256', 'tls.fingerprint'], ['scanner_name', 'scanner'],
])

const httpHeaderFieldPattern = /^(http\.header|http_header|header)\.([a-z0-9_-]+)$/i
const httpHeaderPrefixPattern = /^(http\.header|http_header|header)\.([a-z0-9_-]*)$/i

export const commonHttpHeaderNames = [
  'server',
  'content-type',
  'x-powered-by',
  'set-cookie',
  'location',
  'www-authenticate',
  'x-frame-options',
  'strict-transport-security',
]

export const searchFields = [...descriptions.keys()]
export const searchFieldNames = [...searchFields, ...aliases.keys()]

export function parseHttpHeaderField(field) {
  const match = field?.match(httpHeaderFieldPattern)
  if (!match) return null
  const rawName = match[2]
  if (rawName.length > 128 || !/[a-z0-9]/i.test(rawName)) return null
  return rawName.toLowerCase().replaceAll('_', '-')
}

export function matchHttpHeaderFieldSuggestions(word) {
  const match = word?.match(httpHeaderPrefixPattern)
  if (!match) return []
  const prefix = match[1].toLowerCase()
  const partial = match[2].toLowerCase().replaceAll('_', '-')
  return commonHttpHeaderNames
    .filter((name) => name.startsWith(partial))
    .map((name) => `${prefix}.${name}`)
}

export function canonicalSearchField(field) {
  const name = field?.toLowerCase()
  const headerName = parseHttpHeaderField(name)
  if (headerName) return `http.header.${headerName}`
  return aliases.get(name) ?? name
}

export function searchFieldDescription(field) {
  const canonical = canonicalSearchField(field)
  if (parseHttpHeaderField(canonical)) return descriptions.get('http.header')
  return descriptions.get(canonical)
}
