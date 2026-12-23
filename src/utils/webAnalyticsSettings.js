import { tr } from '../i18n/index.js'
import { isValidAttributeName, isValidScriptUrl } from './webAnalytics.js'

export const PRESET_SCRIPT_URLS = {
  umami: 'https://cloud.umami.is/script.js',
  rybbit: 'https://app.rybbit.io/api/script.js',
}

function parseOrigins(text) {
  return [...new Set(
    String(text || '')
      .split(/[\n,]+/)
      .map((item) => item.trim())
      .filter(Boolean),
  )]
}

function isValidHttpsOrigin(value) {
  if (!value || value.length > 2048 || /[\s\u0000-\u001f\u007f]/.test(value)) return false
  try {
    const parsed = new URL(value)
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return false
    if (parsed.search || parsed.hash || (parsed.pathname && parsed.pathname !== '/')) return false
    if (parsed.hostname.includes('*')) return false
    return value.replace(/\/+$/, '') === parsed.origin
  } catch {
    return false
  }
}

export function settingsForm(data) {
  const doc = data?.document
  if (!Number.isSafeInteger(data?.revision) || data.revision < 1
    || !['none', 'umami', 'rybbit', 'custom'].includes(doc?.provider)
    || typeof doc.track_login_page !== 'boolean'
    || !doc.umami || !doc.rybbit || !doc.custom) {
    throw new Error(tr('网站分析配置响应无效。'))
  }
  return {
    revision: data.revision,
    provider: doc.provider,
    track_login_page: doc.track_login_page,
    umami: {
      script_url: String(doc.umami.script_url || ''),
      website_id: String(doc.umami.website_id || ''),
      host_url: String(doc.umami.host_url || ''),
      domains: String(doc.umami.domains || ''),
      auto_track: doc.umami.auto_track !== false,
      exclude_search: doc.umami.exclude_search !== false,
      do_not_track: doc.umami.do_not_track === true,
    },
    rybbit: {
      script_url: String(doc.rybbit.script_url || ''),
      site_id: String(doc.rybbit.site_id || ''),
      track_spa: doc.rybbit.track_spa !== false,
      session_replay: doc.rybbit.session_replay === true,
    },
    custom: {
      script_url: String(doc.custom.script_url || ''),
      load_mode: doc.custom.load_mode === 'async' ? 'async' : 'defer',
      attributes: Array.isArray(doc.custom.attributes)
        ? doc.custom.attributes.map((attr) => ({
            name: String(attr?.name || ''),
            value: String(attr?.value || ''),
          }))
        : [],
      connect_origins_text: Array.isArray(doc.custom.connect_origins)
        ? doc.custom.connect_origins.join('\n')
        : '',
    },
    change_reason: '',
  }
}

export function validateSettings(form) {
  if (!form || !['none', 'umami', 'rybbit', 'custom'].includes(form.provider)) {
    return tr('请选择支持的网站分析服务。')
  }
  if (form.change_reason.length > 500 || /[\u0000-\u001f\u007f]/.test(form.change_reason)) {
    return tr('变更说明不可超过 500 字符或包含控制字符。')
  }

  const umamiUrl = form.umami.script_url.trim()
  const umamiId = form.umami.website_id.trim()
  const umamiHost = form.umami.host_url.trim()
  if (umamiUrl && !isValidScriptUrl(umamiUrl)) {
    return tr('Umami 脚本地址必须为 https:// 地址或以 / 开头的同源路径。')
  }
  if (umamiHost && !isValidScriptUrl(umamiHost)) {
    return tr('Umami 上报地址必须为 https:// 地址或以 / 开头的同源路径。')
  }
  if (umamiId.length > 128 || /[\s\u0000-\u001f\u007f]/.test(umamiId)) {
    return tr('Umami Website ID 不可包含空白或控制字符，且不能超过 128 字符。')
  }
  if (form.umami.domains.length > 512 || /[\u0000-\u001f\u007f]/.test(form.umami.domains)) {
    return tr('Umami 允许域名列表不可包含控制字符，且不能超过 512 字符。')
  }

  const rybbitUrl = form.rybbit.script_url.trim()
  const rybbitId = form.rybbit.site_id.trim()
  if (rybbitUrl && !isValidScriptUrl(rybbitUrl)) {
    return tr('Rybbit 脚本地址必须为 https:// 地址或以 / 开头的同源路径。')
  }
  if (rybbitId.length > 128 || /[\s\u0000-\u001f\u007f]/.test(rybbitId)) {
    return tr('Rybbit Site ID 不可包含空白或控制字符，且不能超过 128 字符。')
  }

  const customUrl = form.custom.script_url.trim()
  if (customUrl && !isValidScriptUrl(customUrl)) {
    return tr('自定义脚本地址必须为 https:// 地址或以 / 开头的同源路径。')
  }
  if (form.custom.attributes.length > 16) {
    return tr('自定义脚本属性最多支持 16 项。')
  }
  const seenAttrs = new Set()
  for (const attr of form.custom.attributes) {
    const name = attr.name.trim().toLowerCase()
    const value = attr.value.trim()
    if (!name && !value) continue
    if (!isValidAttributeName(name)) {
      return tr('自定义脚本属性名仅允许小写 data-* 以及 crossorigin、integrity、referrerpolicy、id。')
    }
    if (seenAttrs.has(name)) {
      return tr('自定义脚本属性名不可重复。')
    }
    seenAttrs.add(name)
    if (value.length > 512 || /[\u0000-\u001f\u007f]/.test(value)) {
      return tr('自定义脚本属性值不可包含控制字符，且不能超过 512 字符。')
    }
  }

  const origins = parseOrigins(form.custom.connect_origins_text)
  if (origins.length > 8) {
    return tr('额外上报域名最多支持 8 项。')
  }
  if (origins.some((origin) => !isValidHttpsOrigin(origin))) {
    return tr('额外上报域名必须为标准 https://host[:port] 格式，不含路径、参数或通配符。')
  }

  if (form.provider === 'umami' && (!umamiUrl || !umamiId)) {
    return tr('启用 Umami 前须填写脚本地址和 Website ID。')
  }
  if (form.provider === 'rybbit' && (!rybbitUrl || !rybbitId)) {
    return tr('启用 Rybbit 前须填写脚本地址和 Site ID。')
  }
  if (form.provider === 'custom' && !customUrl) {
    return tr('启用自定义分析脚本前须填写脚本地址。')
  }
  return ''
}

export function settingsPayload(form) {
  const problem = validateSettings(form)
  if (problem) throw new Error(problem)
  const customAttributes = form.custom.attributes
    .map((attr) => ({ name: attr.name.trim().toLowerCase(), value: attr.value.trim() }))
    .filter((attr) => attr.name || attr.value)

  return {
    expected_revision: form.revision,
    document: {
      provider: form.provider,
      track_login_page: form.track_login_page,
      umami: {
        script_url: form.umami.script_url.trim(),
        website_id: form.umami.website_id.trim(),
        host_url: form.umami.host_url.trim(),
        domains: form.umami.domains.trim(),
        auto_track: form.umami.auto_track,
        exclude_search: form.umami.exclude_search,
        do_not_track: form.umami.do_not_track,
      },
      rybbit: {
        script_url: form.rybbit.script_url.trim(),
        site_id: form.rybbit.site_id.trim(),
        track_spa: form.rybbit.track_spa,
        session_replay: form.rybbit.session_replay,
      },
      custom: {
        script_url: form.custom.script_url.trim(),
        load_mode: form.custom.load_mode === 'async' ? 'async' : 'defer',
        attributes: customAttributes,
        connect_origins: parseOrigins(form.custom.connect_origins_text),
      },
    },
    change_reason: form.change_reason.trim(),
  }
}

function escapeAttr(value) {
  return String(value).replace(/&/g, '&amp;').replace(/"/g, '&quot;')
}

export function previewScriptTag(form) {
  if (!form || form.provider === 'none') return ''
  let src = ''
  let loadMode = 'defer'
  const attrs = []

  if (form.provider === 'umami') {
    src = form.umami.script_url.trim()
    if (form.umami.website_id.trim()) attrs.push(['data-website-id', form.umami.website_id.trim()])
    if (form.umami.host_url.trim()) attrs.push(['data-host-url', form.umami.host_url.trim()])
    if (form.umami.domains.trim()) attrs.push(['data-domains', form.umami.domains.trim()])
    if (!form.umami.auto_track) attrs.push(['data-auto-track', 'false'])
    if (form.umami.exclude_search) attrs.push(['data-exclude-search', 'true'])
    if (form.umami.do_not_track) attrs.push(['data-do-not-track', 'true'])
  } else if (form.provider === 'rybbit') {
    src = form.rybbit.script_url.trim()
    if (form.rybbit.site_id.trim()) attrs.push(['data-site-id', form.rybbit.site_id.trim()])
    if (!form.rybbit.track_spa) attrs.push(['data-track-spa', 'false'])
    if (form.rybbit.session_replay) attrs.push(['data-session-replay', 'true'])
  } else if (form.provider === 'custom') {
    src = form.custom.script_url.trim()
    loadMode = form.custom.load_mode === 'async' ? 'async' : 'defer'
    for (const attr of form.custom.attributes) {
      const name = attr.name.trim().toLowerCase()
      if (name) attrs.push([name, attr.value.trim()])
    }
  }

  if (!src) return ''
  const parts = [`src="${escapeAttr(src)}"`, loadMode]
  for (const [name, value] of attrs) {
    parts.push(`${name}="${escapeAttr(value)}"`)
  }
  return `<script ${parts.join(' ')}></script>`
}
