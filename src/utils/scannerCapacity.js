import { tr } from '../i18n/index.js'

export function formatPps(pps) {
  if (!Number.isFinite(pps) || pps <= 0) return '-'
  if (pps >= 1_000_000) return `${(pps / 1_000_000).toFixed(2)} Mpps`
  if (pps >= 1_000) return `${(pps / 1_000).toFixed(1)} kpps`
  return `${Math.round(pps)} pps`
}

export function tierBadge(tier) {
  if (tier === 'high') return { text: tr('高能'), class: 'badge-success' }
  if (tier === 'low') return { text: tr('低速'), class: 'badge-warning' }
  if (tier === 'throttled') return { text: tr('降载中'), class: 'badge-error' }
  return { text: tr('标准'), class: 'badge-info' }
}
