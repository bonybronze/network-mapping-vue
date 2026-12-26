import { tr } from '../i18n/index.js'

const STATUS_DEFINITIONS = {
  400: {
    get title() { return tr('请求无效') },
    get description() { return tr('请求格式不正确或缺少必要参数，请检查后重试。') },
    retryPrimary: false,
  },
  403: {
    get title() { return tr('禁止访问') },
    get description() { return tr('您没有权限访问当前页面或资源。') },
    retryPrimary: false,
  },
  404: {
    get title() { return tr('页面未找到') },
    get description() { return tr('您访问的页面不存在，或已被移动和移除。') },
    retryPrimary: false,
  },
  405: {
    get title() { return tr('请求方法不被允许') },
    get description() { return tr('当前页面不支持该请求方式。') },
    retryPrimary: false,
  },
  429: {
    get title() { return tr('请求过于频繁') },
    get description() { return tr('您的访问频率超出限制，请稍后再试。') },
    retryPrimary: true,
  },
  500: {
    get title() { return tr('服务器内部错误') },
    get description() { return tr('服务器处理请求时发生意外错误，请稍后重试。') },
    retryPrimary: true,
  },
  502: {
    get title() { return tr('网关错误') },
    get description() { return tr('上游服务返回了无效响应，请稍后重试。') },
    retryPrimary: true,
  },
  503: {
    get title() { return tr('服务暂不可用') },
    get description() { return tr('服务正在维护或暂时过载，请稍后重试。') },
    retryPrimary: true,
  },
  504: {
    get title() { return tr('网关超时') },
    get description() { return tr('上游服务响应超时，请稍后重试。') },
    retryPrimary: true,
  },
}

const FALLBACK_DEFINITION = {
  get title() { return tr('访问出错') },
  get description() { return tr('处理您的请求时遇到错误，请稍后重试。') },
}

export function normalizeErrorStatus(statusCode, fallback = 500) {
  const parsed = Number.parseInt(String(statusCode ?? ''), 10)
  if (Number.isInteger(parsed) && parsed >= 400 && parsed <= 599) return parsed
  return fallback
}

export function resolveStartupErrorStatus(statusCode) {
  return normalizeErrorStatus(statusCode, 503)
}

export function resolveErrorPage(statusCode, overrides = {}) {
  const normalized = normalizeErrorStatus(statusCode, 500)
  const definition = STATUS_DEFINITIONS[normalized]
  const title = overrides.title || (definition ? definition.title : FALLBACK_DEFINITION.title)
  const description = overrides.description || (definition ? definition.description : FALLBACK_DEFINITION.description)
  const retryPrimary = typeof overrides.retryPrimary === 'boolean'
    ? overrides.retryPrimary
    : (definition ? definition.retryPrimary : normalized >= 500)

  return {
    statusCode: normalized,
    title,
    description,
    retryPrimary,
    documentTitle: `${normalized} · ${title} · Cyberspace Mapping`,
  }
}
