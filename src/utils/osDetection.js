import { tr } from '../i18n/index.js'
const families = { windows: 'Windows', linux: 'Linux', bsd: 'BSD', macos: 'macOS', unix: 'Unix' }
const distributions = { ubuntu: 'Ubuntu', debian: 'Debian', centos: 'CentOS', freebsd: 'FreeBSD', openbsd: 'OpenBSD', netbsd: 'NetBSD' }

const DISTRIBUTION_ICONS = {
  almalinux: 'almalinux',
  alpine: 'alpinelinux',
  alpinelinux: 'alpinelinux',
  arch: 'archlinux',
  archlinux: 'archlinux',
  centos: 'centos',
  debian: 'debian',
  fedora: 'fedora',
  freebsd: 'freebsd',
  kali: 'kalilinux',
  kalilinux: 'kalilinux',
  netbsd: 'netbsd',
  openbsd: 'openbsd',
  redhat: 'redhatlinux',
  redhatlinux: 'redhatlinux',
  rhel: 'redhatlinux',
  rocky: 'rockylinux',
  rockylinux: 'rockylinux',
  ubuntu: 'ubuntu',
}

const FAMILY_ICONS = {
  windows: 'windows',
  linux: 'linux',
  macos: 'apple',
  ios: 'apple',
  ipados: 'apple',
  android: 'android',
  harmonyos: 'harmonyos',
  chromeos: 'chromeos',
}

export function osIconUrl(os) {
  if (!os || os.status !== 'identified') return ''
  const distKey = typeof os.distribution === 'string' ? os.distribution.trim().toLowerCase() : ''
  const familyKey = typeof os.family === 'string' ? os.family.trim().toLowerCase() : ''
  const file = (distKey && DISTRIBUTION_ICONS[distKey]) || (familyKey && FAMILY_ICONS[familyKey]) || ''
  if (!file) return ''
  return `${import.meta.env?.BASE_URL || '/'}assets/client-devices/os/${file}.svg`
}

export function osLabel(os) {
  if (!os) return tr("暂无识别结果")
  if (os.status === 'pending') return tr("识别中")
  if (os.status === 'conflict') return tr("证据冲突")
  if (os.status !== 'identified' || !os.family) return tr("未知")
  return [families[os.family] || os.family, distributions[os.distribution] || os.distribution, os.version].filter(Boolean).join(' · ')
}

export function osConfidence(os) {
  if (os?.status !== 'identified') return ''
  return { get high() { return tr("高") }, get medium() { return tr("中") }, get low() { return tr("低") } }[os.confidence] || ''
}

export const osCsvHeaders = ['系统家族', '系统发行版', '系统版本', '系统识别状态', '系统置信度', '系统判断对象', '系统证据时间', '系统证据过期']

export function osCsvValues(os, formatTime) {
  if (!os) return osCsvHeaders.map(() => '')
  const identified = os.status === 'identified'
  return [
    identified ? os.family || '' : '', identified ? os.distribution || '' : '', identified ? os.version || '' : '',
    os.status || '', identified ? os.confidence || '' : '', os.inference_scope || '',
    os.observed_at == null ? '' : formatTime(os.observed_at), os.stale ? '是' : '否',
  ]
}
