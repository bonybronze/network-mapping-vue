import { tr } from '../i18n/index.js'

export function restoreModeSourceLabel(source) {
  switch (source) {
    case 'cli':
    case 'cli_manage':
      return tr('CLI 管理命令')
    case 'cli_arg':
      return tr('CLI 启动参数 (--elasticsearch-restore-mode)')
    case 'env':
      return tr('Docker / 环境变量 (NM__ELASTICSEARCH__RESTORE_MODE)')
    case 'config':
      return tr('配置文件 (elasticsearch.restore_mode)')
    case 'web':
      return tr('Web 管理界面')
    default:
      return tr('未开启')
  }
}

export function snapshotStateInfo(state) {
  switch (state) {
    case 'SUCCESS':
      return { label: tr('成功'), class: 'badge-success' }
    case 'IN_PROGRESS':
      return { label: tr('进行中'), class: 'badge-info' }
    case 'PARTIAL':
      return { label: tr('部分成功'), class: 'badge-warning' }
    case 'FAILED':
      return { label: tr('失败'), class: 'badge-error' }
    case 'INCOMPATIBLE':
      return { label: tr('版本不兼容'), class: 'badge-error' }
    default:
      return { label: state || tr('未知'), class: 'badge-ghost' }
  }
}

export function esJobOperationInfo(operation) {
  switch (operation) {
    case 'snapshot':
      return { label: tr('创建快照'), class: 'badge-primary' }
    case 'verify':
      return { label: tr('仓库校验'), class: 'badge-info' }
    case 'restore':
      return { label: tr('在线恢复'), class: 'badge-warning' }
    default:
      return { label: operation || tr('未知'), class: 'badge-ghost' }
  }
}

export function restoreModeStrategyLabel(mode) {
  switch (mode) {
    case 'close_and_restore':
      return tr('关闭索引后恢复')
    case 'rename_restore':
      return tr('重命名恢复')
    default:
      return mode || '--'
  }
}

export function recoveryStageInfo(stage) {
  const normalized = String(stage || '').toUpperCase()
  switch (normalized) {
    case 'DONE':
      return { label: tr('已完成'), class: 'badge-success' }
    case 'INDEX':
      return { label: tr('索引文件恢复中'), class: 'badge-info' }
    case 'VERIFY_INDEX':
      return { label: tr('校验索引'), class: 'badge-info' }
    case 'TRANSLOG':
      return { label: tr('重放事务日志'), class: 'badge-warning' }
    case 'FINALIZE':
      return { label: tr('收尾完成中'), class: 'badge-accent' }
    case 'INIT':
      return { label: tr('初始化'), class: 'badge-ghost' }
    default:
      return { label: stage || tr('未知'), class: 'badge-ghost' }
  }
}

export function clusterHealthClass(status) {
  switch (String(status || '').toLowerCase()) {
    case 'green':
      return 'badge-success'
    case 'yellow':
      return 'badge-warning'
    case 'red':
      return 'badge-error'
    default:
      return 'badge-ghost'
  }
}

export function previewRenamedIndex(name, pattern, replacement) {
  if (!name || !pattern || !replacement) return ''
  try {
    return name.replace(new RegExp(pattern, 'g'), replacement)
  } catch {
    return ''
  }
}

export function esJobStatusInfo(status) {
  switch (status) {
    case 'submitted':
      return { label: tr('已提交'), class: 'badge-info' }
    case 'succeeded':
      return { label: tr('成功'), class: 'badge-success' }
    case 'failed':
      return { label: tr('失败'), class: 'badge-error' }
    default:
      return { label: status || tr('未知'), class: 'badge-ghost' }
  }
}

export function formatBytes(value) {
  let bytes = Number(value)
  if (!Number.isFinite(bytes) || bytes < 0) return '--'
  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB']
  let unit = 0
  while (bytes >= 1024 && unit < units.length - 1) {
    bytes /= 1024
    unit += 1
  }
  return `${bytes.toFixed(unit === 0 ? 0 : 1)} ${units[unit]}`
}

export function formatDurationMs(value) {
  const ms = Number(value)
  if (!Number.isFinite(ms) || ms < 0) return '--'
  if (ms < 1000) return `${Math.round(ms)} ms`
  const totalSeconds = Math.floor(ms / 1000)
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  if (hours > 0) return tr('{0} 小时 {1} 分钟 {2} 秒', [hours, minutes, seconds])
  if (minutes > 0) return tr('{0} 分钟 {1} 秒', [minutes, seconds])
  return tr('{0} 秒', [seconds])
}

export function formatDurationSeconds(seconds) {
  const value = Number(seconds)
  if (!Number.isFinite(value) || value < 0) return '--'
  return formatDurationMs(value * 1000)
}

export function buildRestoreExampleCommands(esUrl, repository, snapshot, managedIndices = []) {
  const baseUrl = (esUrl || 'https://127.0.0.1:9200').replace(/\/+$/, '')
  const repo = repository || '<repository>'
  const snap = snapshot || '<snapshot>'
  const indicesList = managedIndices.length > 0
    ? managedIndices.join(',')
    : 'network-mapping-scan-observations-v1-*,network-mapping-execution-endpoints-v2,network-mapping-endpoints-current-v3,network-mapping-dns-observations,network-mapping-dns-records-v1'
  return [
    '# 1. 确认目标快照完整且状态为 SUCCESS',
    `curl -sS "${baseUrl}/_snapshot/${repo}/${snap}?pretty"`,
    '',
    '# 2. 确认本系统已进入「Elasticsearch 备份恢复模式」后再关闭或清理冲突索引',
    `# 如需覆盖恢复常规索引，请先关闭或删除目标冲突索引（生产操作前请先留存当前快照）`,
    `# curl -X POST "${baseUrl}/network-mapping-endpoints-current-v3/_close"`,
    '',
    '# 3. 执行快照恢复（示例：仅恢复系统业务索引，不覆盖全局集群状态）',
    `curl -X POST "${baseUrl}/_snapshot/${repo}/${snap}/_restore?wait_for_completion=true" \\`,
    '  -H "Content-Type: application/json" \\',
    '  -d \'{',
    `    "indices": "${indicesList}",`,
    '    "ignore_unavailable": true,',
    '    "include_global_state": false',
    '  }\'',
    '',
    '# 4. 验证集群健康后退出「Elasticsearch 备份恢复模式」',
    `curl -sS "${baseUrl}/_cluster/health?wait_for_status=yellow&timeout=60s&pretty"`,
  ].join('\n')
}
