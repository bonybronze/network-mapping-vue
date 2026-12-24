import { formatDateTime } from './systemTime.js'
import { tr } from '../i18n/index.js'

export function isTagExpired(tag, now = Date.now()) {
  if (!tag?.expires_at) return false
  const expiresAt = Date.parse(tag.expires_at)
  return Number.isFinite(expiresAt) && expiresAt <= now
}

export function tagTooltip(tag, now = Date.now()) {
  if (!tag) return ''
  const parts = []
  const title = isTagExpired(tag, now) ? `${tag.name} (${tr('已过期')})` : tag.name
  parts.push([title, tag.description].filter(Boolean).join(' — '))
  if (tag.assigned_at) {
    const formatted = formatDateTime(tag.assigned_at)
    if (formatted && formatted !== '-') {
      parts.push(tr('打标时间：{0}', [formatted]))
    }
  }
  if (tag.expires_at) {
    const formatted = formatDateTime(tag.expires_at)
    if (formatted && formatted !== '-') {
      parts.push(tr('过期时间：{0}', [formatted]))
    }
  }
  return parts.filter(Boolean).join(' · ')
}
