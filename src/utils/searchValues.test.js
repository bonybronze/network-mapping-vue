import assert from 'node:assert/strict'
import test from 'node:test'
import { getSearchSyntaxHint } from './searchSyntax.js'
import { buildSearchValueSuggestions, searchObservationField, supportsSearchValues } from './searchValues.js'

function suggestions(
  query,
  { observed = [], observedLabels = null, extraFallbackValues = [], tags = [], includeValuePrefixes = false, suppressOnExactMatch = false, locale = 'zh-CN' } = {},
) {
  const context = getSearchSyntaxHint(query, { includeValuePrefixes })?.valueContext
  return buildSearchValueSuggestions(query, context, observed, tags, { suppressOnExactMatch, observedLabels, extraFallbackValues, locale })
}

test('preserves complete-query history until explicit value completion', () => {
  const query = 'country = CN AND service = HT'
  assert.equal(getSearchSyntaxHint(query), null)
  assert.deepEqual(suggestions(query, { observed: ['http-alt'], includeValuePrefixes: true }), [
    { text: 'http-alt', matchLength: 2, value: 'country = CN AND service = http-alt', observed: true },
    { text: 'http', matchLength: 2, value: 'country = CN AND service = http', observed: false },
    { text: 'https', matchLength: 2, value: 'country = CN AND service = https', observed: false },
  ])
  assert.deepEqual(suggestions('service:HT', { includeValuePrefixes: true }).map(({ value }) => value), [
    'service:http', 'service:https',
  ])
  assert.deepEqual(suggestions('EXISTS(service)', { includeValuePrefixes: true }), [])
})

test('inserts numeric, enum, and text values in their DSL positions', () => {
  assert.deepEqual(suggestions('has_endpoint(os.score IN (80,', { observed: ['90'] })[0], {
    text: '90', matchLength: 0, value: 'has_endpoint(os.score IN (80, 90', observed: true,
  })
  assert.deepEqual(suggestions('tls.self_signed=', { observed: ['false'] }).map(({ value, observed }) => [value, observed]), [
    ['tls.self_signed= false', true], ['tls.self_signed= true', false],
  ])
  const tags = [{ id: 9, name: '生产"环境\\一', category_name: '业务 区域' }]
  const [tag] = suggestions('tag = "生', { tags })
  assert.equal(tag.value, String.raw`tag = "生产\"环境\\一"`)
  assert.equal(tag.matchLength, 1)
  assert.equal(getSearchSyntaxHint(tag.value), null)
  assert.equal(suggestions('tag.id IN (', { tags })[0].value, 'tag.id IN (9')
  assert.equal(suggestions('tag.category =', { tags })[0].value, 'tag.category = "业务 区域"')
  assert.equal(suggestions('last_seen >=')[0].value, 'last_seen >= now-1h')
})

test('keeps port syntax and manual input available without port value recommendations', () => {
  assert.equal(searchObservationField('port'), null)
  assert.equal(supportsSearchValues('port'), false)
  assert.deepEqual(suggestions('port = '), [])
  assert.deepEqual(suggestions('port IN (', { observed: ['443'] }), [])
  assert.deepEqual(suggestions('port = 4', { includeValuePrefixes: true }), [])
  assert.ok(getSearchSyntaxHint('port').suggestions.some(({ text }) => text === 'port ='))
  assert.equal(getSearchSyntaxHint('port = 443'), null)
})

test('prioritizes observed values, removes duplicates and caps displayed candidates', () => {
  const values = suggestions('service = ', { observed: ['https', 'HTTPS', ...Array.from({ length: 30 }, (_, i) => `service.${i}`)] })
  assert.equal(values.length, 24)
  assert.equal(values[0].text, 'https')
  assert.equal(values.filter(({ text }) => text.toLowerCase() === 'https').length, 1)
  assert.ok(values.every(({ observed }) => observed))
  assert.equal(searchObservationField('country_code'), 'country')
  assert.equal(searchObservationField('service.os.version'), 'os.version')
  assert.equal(searchObservationField('tls.cipher_suite'), 'tls.cipher')
  assert.equal(searchObservationField('web.tech'), 'tech')
  assert.equal(searchObservationField('tag'), null)
  assert.equal(supportsSearchValues('tag'), true)
  assert.equal(supportsSearchValues('banner'), false)
})

test('recommends common services like rdp below observed values even when unobserved', () => {
  const values = suggestions('service = ', { observed: ['http', 'ssh'] })
  assert.deepEqual(values.slice(0, 2).map(({ text, observed }) => [text, observed]), [
    ['http', true],
    ['ssh', true],
  ])
  const rdp = values.find(({ text }) => text === 'rdp')
  assert.deepEqual(rdp, { text: 'rdp', matchLength: 0, value: 'service = rdp', observed: false })
  assert.ok(values.indexOf(rdp) > 1)
  assert.ok(suggestions('service = r', { observed: ['redis'], includeValuePrefixes: true }).some(({ text, observed }) => text === 'rdp' && !observed))
})

test('offers tech value prefixes automatically while an exact candidate can restore history', () => {
  const options = { includeValuePrefixes: true, suppressOnExactMatch: true }
  assert.deepEqual(suggestions('tech = v', options), [
    { text: 'vue', matchLength: 1, value: 'tech = vue', observed: false },
  ])
  assert.deepEqual(suggestions('web.tech:V', { ...options, observed: ['varnish', 'vue'] }).map(({ text }) => text), ['varnish', 'vue'])
  assert.deepEqual(suggestions('tech = vue', options), [])
  assert.deepEqual(suggestions('service = http', options), [])
  assert.deepEqual(suggestions('service = http', { includeValuePrefixes: true }).map(({ text }) => text), ['https'])
})

test('supports observed and common value suggestions for http.header_name', () => {
  assert.equal(searchObservationField('http.header_name'), 'http.header_name')
  assert.equal(searchObservationField('header_name'), 'http.header_name')
  assert.equal(supportsSearchValues('http.header_name'), true)
  assert.equal(searchObservationField('http.header'), null)
  assert.equal(searchObservationField('http.header.server'), null)
  const values = suggestions('http.header_name = x-', { observed: ['x-jenkins', 'x-powered-by'], includeValuePrefixes: true })
  assert.deepEqual(values.map(({ text, observed }) => [text, observed]), [
    ['x-jenkins', true],
    ['x-powered-by', true],
    ['x-frame-options', false],
  ])
})

test('attaches org metadata to asn suggestions and supports observed and fallback entries', () => {
  assert.equal(searchObservationField('asn'), 'asn')
  const values = suggestions('asn = ', {
    observed: ['123'],
    observedLabels: { 123: 'Example Telecom' },
  })
  assert.deepEqual(values[0], {
    text: '123',
    matchLength: 0,
    value: 'asn = 123',
    observed: true,
    meta: 'Example Telecom',
  })
  const cloudflare = values.find(({ text }) => text === '13335')
  assert.deepEqual(cloudflare, {
    text: '13335',
    matchLength: 0,
    value: 'asn = 13335',
    observed: false,
    meta: 'Cloudflare, Inc.',
  })
  const prefixed = suggestions('asn = AS41', { includeValuePrefixes: true })
  assert.equal(prefixed[0].text, '4134')
  assert.equal(prefixed[0].meta, 'China Telecom')
})

test('attaches ASN metadata to org/as_org suggestions and supports observed and fallback entries', () => {
  assert.equal(searchObservationField('org'), 'org')
  assert.equal(searchObservationField('as_org'), 'org')
  assert.equal(supportsSearchValues('as_org'), true)
  const values = suggestions('as_org = ', {
    observed: ['Example ISP'],
    observedLabels: { 'Example ISP': 'AS64512' },
  })
  assert.deepEqual(values[0], {
    text: 'Example ISP',
    matchLength: 0,
    value: 'as_org = "Example ISP"',
    observed: true,
    meta: 'AS64512',
  })
  const cf = values.find(({ text }) => text === 'Cloudflare, Inc.')
  assert.equal(cf.observed, false)
  assert.equal(cf.meta, 'AS13335')
})

test('attaches flag code and localized country name to country suggestions', () => {
  const zhValues = suggestions('country = ', { observed: ['US'], locale: 'zh-CN' })
  assert.equal(zhValues[0].text, 'US')
  assert.equal(zhValues[0].observed, true)
  assert.equal(zhValues[0].countryCode, 'US')
  assert.ok(zhValues[0].meta.includes('美'))

  const cnFallback = zhValues.find(({ text }) => text === 'CN')
  assert.equal(cnFallback.observed, false)
  assert.equal(cnFallback.countryCode, 'CN')
  assert.ok(cnFallback.meta.includes('中'))

  const enValues = suggestions('country = C', { includeValuePrefixes: true, locale: 'en' })
  assert.equal(enValues[0].text, 'CN')
  assert.equal(enValues[0].countryCode, 'CN')
  assert.equal(enValues[0].meta, 'China')

  const exactAsn = suggestions('asn = 3462', {
    includeValuePrefixes: true,
    suppressOnExactMatch: true,
    extraFallbackValues: ['3462', '34620'],
    observedLabels: { 3462: 'Data Communication Business Group' },
  })
  assert.deepEqual(exactAsn[0], {
    text: '3462',
    matchLength: 4,
    value: 'asn = 3462',
    observed: false,
    meta: 'Data Communication Business Group',
  })

  const exactCountry = suggestions('country = CN', {
    includeValuePrefixes: true,
    suppressOnExactMatch: true,
    locale: 'en',
  })
  assert.equal(exactCountry[0].text, 'CN')
  assert.equal(exactCountry[0].countryCode, 'CN')
  assert.equal(exactCountry[0].meta, 'China')

  const nauru = suggestions('country = nr', {
    includeValuePrefixes: true,
    suppressOnExactMatch: true,
    locale: 'zh-CN',
  })
  assert.equal(nauru[0].text, 'NR')
  assert.equal(nauru[0].countryCode, 'NR')
  assert.equal(nauru[0].observed, false)
  assert.ok(nauru[0].meta.includes('瑙鲁'))
})
