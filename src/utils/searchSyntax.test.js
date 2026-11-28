import assert from 'node:assert/strict'
import test from 'node:test'
import { getSearchSyntaxHint, searchOperatorExamples } from './searchSyntax.js'

test('shows history for empty input and complete search expressions', () => {
  for (const query of [
    '', '  ', '192.0.2.10', '192.0.2.0/24', '2001:db8::/32',
    'PORT = 443', 'port:443', 'ip:2001:db8::1', 'tag:"生产环境"', 'banner~"nginx"', 'service !~ http',
    String.raw`banner ~ 'foo \' AND bar'`,
    'dns.domain = "example.com" AND (port = 443 OR port = 80)',
    'NOT EXISTS(banner) OR banner EXISTS', 'has_endpoint(port IN (80, 443,))',
    'country_code NOT IN (CN, US)', 'tls.not_after < "2026-10-01T00:00:00Z"',
  ]) {
    assert.equal(getSearchSyntaxHint(query), null, query)
  }
})

test('suggests the next part of a recognized unfinished expression', () => {
  const cases = [
    ['por', '请补全搜索字段或关键字', ['port']],
    ['banner !', '请输入运算符', ['!=', '!~']],
    ['port !', '请输入运算符', ['!=']],
    ['service n', '请输入运算符', ['NOT IN']],
    ['service ~', '请输入搜索值', []],
    ['port =', '请输入搜索值', []],
    ['service:', '请输入搜索值', []],
    [String.raw`banner ~ "abc\"`, '请补全结束引号', [String.raw`"abc\""`]],
    ['port = 443 AN', '请补全逻辑运算符', ['AND']],
    ['port = 443 AND', '请输入搜索字段', ['port', 'service', 'domain', 'NOT', 'EXISTS(', 'HAS_ENDPOINT(']],
    ['port NOT', '请补全 NOT IN', ['IN']],
    ['port IN (80', '请继续输入列表值或右括号', [',', ')']],
    ['EXISTS(banner', '请补全右括号', [')']],
    ['192.0.2.', '请补全 IP 地址或 CIDR 网段', ['192.0.2.10', '192.0.2.0/24']],
  ]
  for (const [query, message, labels] of cases) {
    const hint = getSearchSyntaxHint(query)
    assert.equal(hint.message, message, query)
    assert.deepEqual(hint.suggestions.map(({ text }) => text), labels, query)
  }
})

test('suggests the available operators for each field, including aliases', () => {
  const cases = [
    ['banner', ['=', '!=', '~', '!~', 'IN', 'NOT IN', 'EXISTS']],
    ['dns.domain', ['=', '!=', '~', '!~', 'IN', 'NOT IN']],
    ['port', ['=', '!=', '>', '>=', '<', '<=', 'IN', 'NOT IN', 'EXISTS']],
    ['service.os.score', ['=', '!=', '>', '>=', '<', '<=', 'IN', 'NOT IN', 'EXISTS']],
    ['tls.not_after', ['=', '!=', '>', '>=', '<', '<=', 'EXISTS']],
    ['network', ['=', '!=', 'IN', 'NOT IN', 'EXISTS']],
    ['web.tech', ['=', '!=', 'IN', 'NOT IN', 'EXISTS']],
    ['tls.self_signed', ['=', '!=', 'EXISTS']],
  ]
  for (const [field, operators] of cases) {
    const hint = getSearchSyntaxHint(field)
    assert.equal(hint.message, '请输入运算符', field)
    assert.deepEqual(hint.suggestions.map(({ text }) => text), [...operators.map((operator) => `${field} ${operator}`), `${field}:`], field)
  }
  assert.deepEqual(searchOperatorExamples, ['=', '!=', '~', '!~', '>', '>=', '<', '<=', 'IN (...)', 'NOT IN (...)', 'EXISTS(...)', 'field:value'])
})

test('fills the suggested syntax while preserving earlier conditions and highlights the matching prefix', () => {
  const cases = [
    ['POR', 'port', 3, 'port'],
    ['  port = 443 AND sEr', 'service', 3, '  port = 443 AND service'],
    ['port = 443 AND BANNER ', 'BANNER ~', 6, 'port = 443 AND BANNER ~'],
    ['banner !', '!~', 1, 'banner !~'],
    ['service n', 'NOT IN', 1, 'service NOT IN'],
    ['port NOT', 'IN', 0, 'port NOT IN'],
    ['port = 443 AN', 'AND', 2, 'port = 443 AND'],
    ['port = 443 AND', 'EXISTS(', 0, 'port = 443 AND EXISTS('],
    ['EXISTS(', 'banner', 0, 'EXISTS(banner'],
    ['EXISTS(banner', ')', 0, 'EXISTS(banner)'],
    ['port IN (80', ',', 0, 'port IN (80,'],
    ['port IN (80', ')', 0, 'port IN (80)'],
    ['banner ~ "text\\', '"text\\\\"', 6, 'banner ~ "text\\\\"'],
    ['2001:db8::/', '2001:db8::/64', 11, '2001:db8::/64'],
  ]
  for (const [query, text, matchLength, value] of cases) {
    const suggestion = getSearchSyntaxHint(query).suggestions.find((item) => item.text === text)
    assert.deepEqual(suggestion, { text, matchLength, value }, query)
    assert.notEqual(getSearchSyntaxHint(value)?.message, '无法识别的语法', value)
  }
})

test('flags unfamiliar fields and malformed expressions immediately', () => {
  for (const query of [
    'unknown_field', 'prt = 443', 'prt:"unfinished', 'po = 443',
    'port == 443', 'port ! 443', 'port IN ()', 'port IN (80,,443)',
    'port = 443 && service = https', 'port = 443 service = https',
    'port = 443)', 'has_endpoint()', 'EXISTS(banner:foo)',
    '192.0.2.10/33', 'port ~ 443', 'banner > nginx', 'tls.self_signed IN true', 'tls.not_after IN now',
    'web.tech !~ nginx', 'EXISTS(dns.domain)', 'domain EXISTS',
  ]) {
    assert.equal(getSearchSyntaxHint(query).message, '无法识别的语法', query)
  }
})
