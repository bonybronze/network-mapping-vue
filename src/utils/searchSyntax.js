import { isIpv4Target, isIpv6Target } from './scanTargets.js'

// Keep the field names and aliases in sync with search_dsl.rs (Field::parse).
export const searchFields = [
  'ip', 'domain', 'asn', 'isp', 'org', 'country', 'city', 'tag', 'tag.id', 'tag.kind', 'tag.category',
  'port', 'protocol', 'service', 'product', 'banner', 'os.family', 'os.distribution', 'os.version',
  'os.confidence', 'os.status', 'os.score', 'tech', 'web.status', 'title', 'http.body', 'icon_md5',
  'js_name', 'js_md5', 'tls.mode', 'tls.version', 'tls.cipher', 'tls.subject', 'tls.issuer', 'tls.san',
  'tls.serial', 'tls.not_before', 'tls.not_after', 'tls.fingerprint', 'tls.self_signed',
  'source', 'scanner', 'first_seen', 'last_seen',
]
const fields = new Set([
  ...searchFields, 'network', 'dns.domain', 'as_org', 'country_code', 'city_name',
  'service.os.family', 'service.os.distribution', 'service.os.version', 'service.os.confidence',
  'service.os.status', 'service.os.score', 'web.tech', 'http.title', 'http_body', 'icon', 'web.icon',
  'js.name', 'js.md5', 'tls.cipher_suite', 'tls_subject', 'tls.names', 'tls.serial_number',
  'tls.fingerprint_sha256', 'scanner_name',
])
const conditionKeywords = ['NOT', 'EXISTS', 'HAS_ENDPOINT']
const equalityOperators = ['=', '!=']
const containsOperators = ['~', '!~']
const rangeOperators = ['>', '>=', '<', '<=']
const setOperators = ['IN', 'NOT']
const textOperators = [...equalityOperators, ...containsOperators, ...setOperators]
const numericOperators = [...equalityOperators, ...rangeOperators, ...setOperators]
const timeOperators = [...equalityOperators, ...rangeOperators]
const exactSetOperators = [...equalityOperators, ...setOperators]
// Mirror the operator restrictions in the backend DSL compiler, including aliases.
const operatorsByField = new Map([
  ...['port', 'tag.id', 'os.score', 'service.os.score'].map((field) => [field, numericOperators]),
  ...['first_seen', 'last_seen', 'tls.not_before', 'tls.not_after'].map((field) => [field, timeOperators]),
  ...['ip', 'network', 'tech', 'web.tech', 'product'].map((field) => [field, exactSetOperators]),
  ['tls.self_signed', equalityOperators],
])
const domainFields = new Set(['domain', 'dns.domain'])
const logicalOperators = ['AND', 'OR']
const tokenPattern = /(?<quoted>"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*')|(?<unclosed>["'][\s\S]*)|!=|!~|>=|<=|[(),=!~<>]|(?<word>[^\s(),=!~<>"']+)/gu
const invalid = { message: '无法识别的语法' }

function operatorLabel(operator) {
  return operator === 'NOT' ? 'NOT IN' : operator
}

export const searchOperatorExamples = [
  ...equalityOperators, ...containsOperators, ...rangeOperators,
  ...setOperators.map((operator) => `${operatorLabel(operator)} (...)`), 'EXISTS(...)', 'field:value',
]

class SyntaxHint extends Error {
  constructor(message, suggestions = []) {
    super(message)
    this.suggestions = suggestions
  }
}

// A null hint means the history card can show its usual contents.
export function getSearchSyntaxHint(query) {
  const trimmed = query.trim()
  if (!trimmed) return null
  if ([...trimmed].length > 2048) return invalid
  if (isIpv4Target(trimmed) || isIpv6Target(trimmed)) return null

  const addressInput = query.trimStart()
  const addressStart = query.length - addressInput.length
  if (addressInput.endsWith('/')) {
    const address = addressInput.slice(0, -1)
    const prefixes = isIpv4Target(address) ? [24, 32] : isIpv6Target(address) ? [64, 128] : []
    if (prefixes.length && !address.includes('/')) {
      const suggestions = suggestAt(addressStart, prefixes.map((prefix) => `${addressInput}${prefix}`))
      return { message: '请补全 IP 地址或 CIDR 网段', suggestions }
    }
  }
  if (/^(?:\d{1,3}\.){0,3}\d{0,3}$/.test(addressInput) && addressInput.split('.').every((part) => Number(part) <= 255)) {
    const examples = ['192.0.2.10', '192.0.2.0/24'].filter((example) => example.startsWith(addressInput))
    return { message: '请补全 IP 地址或 CIDR 网段', suggestions: suggestAt(addressStart, examples) }
  }

  const tokens = Array.from(query.matchAll(tokenPattern), (match) => ({
    text: match[0],
    key: match[0].toUpperCase(),
    start: match.index,
    atEnd: match.index + match[0].length === query.length,
    ...match.groups,
  }))
  let position = 0

  function suggestAt(start, labels, separator = '') {
    const typed = query.slice(start).trimEnd()
    const before = query.slice(0, start)
    return labels.map((label) => {
      let matchLength = 0
      while (matchLength < typed.length && matchLength < label.length
        && typed[matchLength].toLowerCase() === label[matchLength].toLowerCase()) {
        matchLength++
      }
      return { text: label, matchLength, value: before + separator + label }
    })
  }

  function wordSeparator() {
    return /[\s(]$/.test(query) ? '' : ' '
  }

  function take(key) {
    if (tokens[position]?.key !== key) return false
    position++
    return true
  }

  function expect(options, message, { labels = options, start = query.length, separator = '' } = {}) {
    const token = tokens[position]
    if (!token) throw new SyntaxHint(message, suggestAt(start, labels, separator))
    if (options.includes(token.key)) {
      position++
      return token.key
    }
    const matches = token.atEnd ? options.filter((option) => option.startsWith(token.key)) : []
    if (matches.length) throw new SyntaxHint(message, suggestAt(token.start, matches.map(operatorLabel)))
    throw new SyntaxHint(invalid.message)
  }

  function expectValue() {
    const token = tokens[position]
    if (!token) throw new SyntaxHint('请输入搜索值')
    if (token.unclosed) {
      const escapeCount = token.text.match(/\\+$/)?.[0].length ?? 0
      const closing = (escapeCount % 2 ? '\\' : '') + token.text[0]
      throw new SyntaxHint('请补全结束引号', suggestAt(token.start, [token.text + closing]))
    }
    if (!token.word && !token.quoted) throw new SyntaxHint(invalid.message)
    position++
  }

  function expectField(inPredicate) {
    const token = tokens[position]
    if (!token) {
      const examples = inPredicate ? ['port', 'service', 'domain', 'NOT', 'EXISTS(', 'HAS_ENDPOINT('] : ['port', 'service', 'banner']
      throw new SyntaxHint('请输入搜索字段', suggestAt(query.length, examples, wordSeparator()))
    }
    const word = token.word?.toLowerCase()
    if (word) {
      const colon = inPredicate ? word.indexOf(':') : -1
      const field = colon === -1 ? word : word.slice(0, colon)
      if (fields.has(field) && (inPredicate || !domainFields.has(field))) {
        position++
        return { field, shorthand: colon === -1 ? undefined : word.slice(colon + 1) }
      }
      if (token.atEnd) {
        const matches = [...fields].filter((name) => name.startsWith(word) && (inPredicate || !domainFields.has(name)))
        if (inPredicate) matches.push(...conditionKeywords.filter((keyword) => keyword.startsWith(token.key)))
        if (matches.length) throw new SyntaxHint('请补全搜索字段或关键字', suggestAt(token.start, matches.slice(0, 6)))
      }
    }
    throw new SyntaxHint(invalid.message)
  }

  function parseValues() {
    if (!take('(')) return expectValue()
    let count = 0
    do {
      expectValue()
      if (++count > 100) throw new SyntaxHint(invalid.message)
      if (take(')')) return
      expect([','], '请继续输入列表值或右括号', { labels: [',', ')'] })
      // The server accepts a trailing comma in IN lists.
    } while (!take(')'))
  }

  function parseCondition(depth) {
    if (depth > 12) throw new SyntaxHint(invalid.message)
    if (take('NOT')) return parseCondition(depth + 1)
    if (take('EXISTS')) {
      expect(['('], '请输入左括号')
      expectField(false)
      expect([')'], '请补全右括号')
      return
    }
    if (take('HAS_ENDPOINT')) expect(['('], '请输入左括号')
    else if (!take('(')) {
      const { field, shorthand } = expectField(true)
      if (shorthand !== undefined) {
        if (!shorthand) expectValue()
        return
      }
      const operators = [...(operatorsByField.get(field) ?? textOperators)]
      if (!domainFields.has(field)) operators.push('EXISTS')
      const fieldToken = tokens[position - 1]
      const labels = operators.map((operator) => `${fieldToken.text} ${operatorLabel(operator)}`)
      const operator = expect(operators, '请输入运算符', { labels: [...labels, `${fieldToken.text}:`], start: fieldToken.start })
      if (operator === 'EXISTS') return
      if (operator === 'NOT') expect(['IN'], '请补全 NOT IN', { separator: wordSeparator() })
      if (operator === 'IN' || operator === 'NOT') parseValues()
      else expectValue()
      return
    }
    parseConditions(depth + 1)
    expect([')'], '请补全右括号')
  }

  function parseConditions(depth) {
    parseCondition(depth)
    while (position < tokens.length && tokens[position].key !== ')') {
      expect(logicalOperators, '请补全逻辑运算符')
      parseCondition(depth)
    }
  }

  try {
    parseConditions(0)
    return position === tokens.length ? null : invalid
  } catch (error) {
    if (!(error instanceof SyntaxHint)) throw error
    return { message: error.message, suggestions: error.suggestions }
  }
}
