import { tr } from '../i18n/index.js'
import { createGeetestWidget } from './humanVerification/geetest.js'
import { createRecaptchaWidget } from './humanVerification/recaptcha.js'
import { createTurnstileWidget } from './humanVerification/turnstile.js'

const adapters = {
  turnstile: createTurnstileWidget,
  recaptcha: createRecaptchaWidget,
  geetest: createGeetestWidget,
}

const SUPPORTED_PROVIDERS = new Set(['turnstile', 'recaptcha', 'geetest'])
const SUPPORTED_ACTIONS = new Set(['login', 'do_not_scan'])

export function parseHumanVerificationConfig(value) {
  if (!value || value.schema_version !== 1 || !Array.isArray(value.actions)) {
    throw new Error(tr("无法读取登录验证配置，请刷新后重试。"))
  }
  if (value.provider === 'none' && value.actions.length === 0 && value.widget === null) {
    return { schema_version: 1, provider: 'none', actions: [], widget: null }
  }
  if (
    SUPPORTED_PROVIDERS.has(value.provider)
    && value.actions.length > 0
    && value.actions.every((action) => SUPPORTED_ACTIONS.has(action))
    && typeof value.widget?.site_key === 'string'
    && value.widget.site_key.trim()
  ) {
    return {
      schema_version: 1,
      provider: value.provider,
      actions: [...value.actions],
      widget: {
        site_key: value.widget.site_key,
        theme: value.widget.theme || 'auto',
        size: value.widget.size || (value.provider === 'turnstile' ? 'flexible' : 'normal'),
      },
    }
  }
  throw new Error(tr("当前登录验证配置不受支持，请联系管理员。"))
}

export function requiresHumanVerification(config, action = 'login') {
  return config?.provider !== 'none' && config?.actions.includes(action)
}

export function verificationAdapter(config) {
  const adapter = adapters[config?.provider]
  if (!adapter) throw new Error(tr("当前验证服务不受支持。"))
  return adapter
}

export function loginProof(config, proof, action = 'login') {
  if (!config) throw new Error(tr("请等待登录验证配置加载完成。"))
  const policy = parseHumanVerificationConfig(config)
  if (!requiresHumanVerification(policy, action)) return {}
  if (policy.provider === 'geetest') {
    if (
      !proof || typeof proof !== 'object'
      || typeof proof.lot_number !== 'string' || !proof.lot_number.trim()
      || typeof proof.captcha_output !== 'string' || !proof.captcha_output.trim()
      || typeof proof.pass_token !== 'string' || !proof.pass_token.trim()
      || typeof proof.gen_time !== 'string' || !proof.gen_time.trim()
    ) {
      throw new Error(tr("请先完成人机验证。"))
    }
    return {
      human_verification: {
        lot_number: proof.lot_number,
        captcha_output: proof.captcha_output,
        pass_token: proof.pass_token,
        gen_time: proof.gen_time,
      },
    }
  }
  if (typeof proof !== 'string' || !proof.trim()) throw new Error(tr("请先完成人机验证。"))
  return { human_verification: { token: proof } }
}
