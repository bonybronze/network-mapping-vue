import { tr } from '../i18n/index.js'
export const cacheDefaults = { enabled: true, realtime_ttl_seconds: 30, history_ttl_seconds: 30, snapshot_ttl_seconds: 60, max_entries: 256, max_size_mib: 32, max_entry_kib: 2048, max_groups: 20000, concurrency: 2, queue_size: 8, queue_seconds: 2, query_seconds: 15, max_subscribers: 16, per_user_in_flight: 1, per_user_per_minute: 12, rate_users: 4096 }
export const cacheFields = [
  { key: 'realtime_ttl_seconds', get label() { return tr("实时统计有效期（秒）") }, min: 5, max: 3600 },
  { key: 'history_ttl_seconds', get label() { return tr("任务历史有效期（秒）") }, min: 5, max: 86400 },
  { key: 'snapshot_ttl_seconds', get label() { return tr("快照统计有效期（秒）") }, min: 10, max: 86400 },
  { key: 'max_entries', get label() { return tr("最大缓存条目数") }, min: 16, max: 65536 },
  { key: 'max_size_mib', get label() { return tr("总容量上限（MiB）") }, min: 8, max: 32768 },
  { key: 'max_groups', get label() { return tr("统计分组上限") }, min: 1, max: 65536 },
  { key: 'max_entry_kib', get label() { return tr("单条容量上限（KiB）") }, min: 256, max: 32768 },
  { key: 'concurrency', get label() { return tr('统计并发上限（集群共享）') }, min: 1, max: 64 },
  { key: 'queue_size', get label() { return tr('每实例等待队列容量') }, min: 0, max: 256 },
  { key: 'queue_seconds', get label() { return tr('最长排队时间（秒）') }, min: 1, max: 10 },
  { key: 'query_seconds', get label() { return tr('查询总等待预算（秒）') }, min: 11, max: 120 },
  { key: 'max_subscribers', get label() { return tr('相同查询共享人数') }, min: 1, max: 1024 },
  { key: 'per_user_in_flight', get label() { return tr('每用户在途冷查询数') }, min: 1, max: 64 },
  { key: 'per_user_per_minute', get label() { return tr('每用户每分钟冷查询数') }, min: 1, max: 6000 },
  { key: 'rate_users', get label() { return tr('限频登记用户容量') }, min: 1, max: 1000000 },
]
export function validateCache(config) {
  if (typeof config.enabled !== 'boolean') return tr("请选择是否启用缓存")
  for (const field of cacheFields) {
    const value = config[field.key]
    if (!Number.isInteger(value) || value < field.min || value > field.max) return tr("{0}应为 {1}～{2} 的整数", [field.label, field.min, field.max])
  }
  if (config.max_entry_kib > config.max_size_mib * 1024) return tr("单条容量不能超过总容量")
  return ''
}
