import { tr } from '../i18n/index.js'

export function scannerStatus(item, maintenance) {
  if (!item || item.is_enable !== true) {
    return { key: 'pending', text: tr('待注册'), class: 'badge-warning' }
  }
  if (item.runtime_state === 'stopping') {
    return {
      key: 'stopped', text: tr('已停止'), class: 'badge-warning',
      title: tr('扫描器已上报停止状态。频繁重启时请查看错误诊断。')
    }
  }
  if (maintenance?.phase === 'active' && item.current_task_id) {
    return { key: 'maintenance-scanning', text: tr('维护中 · 本地扫描'), class: 'badge-warning' }
  }
  if (maintenance?.phase === 'active' || (maintenance?.phase === 'draining' && !item.current_task_id)) {
    return { key: 'maintenance', text: tr('维护休眠'), class: 'badge-warning' }
  }
  if (item.is_online === true) {
    if (item.runtime_state === 'scanning') {
      return {
        key: 'online', class: 'badge-info',
        text: maintenance?.phase === 'draining' ? tr('扫描中 · 正在冻结任务') : tr('扫描中')
      }
    }
    return { key: 'online', text: tr('在线 · 空闲'), class: 'badge-success' }
  }
  return { key: 'offline', text: tr('离线'), class: 'badge-error' }
}
