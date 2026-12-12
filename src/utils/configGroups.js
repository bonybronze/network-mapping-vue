import { tr } from '../i18n/index.js'

export const groupKinds = ['ip', 'domain', 'asn', 'country', 'port']
export const MAX_GROUP_SELECTION = 50
export const GROUP_SEARCH_DEBOUNCE_MS = 600
export const GROUP_OPTION_PREVIEW_LIMIT = 50
export function groupKindLabel(kind) {
  return { ip: tr('IP 组'), domain: tr('域名组'), asn: tr('ASN 组'), country: tr('国家及地区组'), port: tr('端口组'), user: tr('用户组') }[kind] || kind
}
export function groupForm(group = null, kind = 'ip') {
  return {
    id: group?.id || null,
    revision: group?.revision || null,
    name: group?.name || '',
    description: group?.description || '',
    kind: group?.kind || kind,
    text: (group?.values || []).join(group?.kind === 'port' ? ',' : '\n'),
    user_mode: group?.user_mode || 'selected',
    user_ids: [...(group?.user_ids || [])],
    users: [...(group?.users || [])],
  }
}
export function groupPayload(form) {
  if (!form.name.trim() || [...form.name.trim()].length > 80) throw new Error(tr('请输入 1–80 个字符的组名称'))
  const result = { name: form.name.trim(), description: form.description.trim(), kind: form.kind }
  if (form.id) result.expected_revision = form.revision
  if (form.kind === 'user') {
    result.user_mode = form.user_mode
    result.user_ids = form.user_mode === 'all' ? [] : [...new Set(form.user_ids)]
    if (form.user_mode === 'selected' && !result.user_ids.length) throw new Error(tr('请至少选择一个用户'))
  } else {
    result.values = form.kind === 'port' ? [form.text.trim()] : form.text.trim().split(/[,\s]+/u).filter(Boolean)
    if (!form.text.trim()) throw new Error(tr('组内容不能为空'))
  }
  return result
}
export function groupSummary(group) {
  if (group.user_mode === 'all') return tr('所有用户（自动匹配）')
  if (group.kind === 'user') return tr('已指定 {0} 个用户', [group.item_count ?? group.user_ids?.length ?? 0])
  return (group.preview || group.values || []).slice(0, 3).map(value => group.kind === 'asn' ? `AS${value}` : String(value)).join(', ')
}
// Selection rows use all provided preview entries; a partial server preview is
// explicit, while CSS applies the width-dependent visual truncation.
export function groupOptionSummary(group) {
  if (group.kind === 'user') return groupSummary(group)
  const values = group.preview || group.values || []
  const text = values.map(value => group.kind === 'asn' ? `AS${value}` : String(value)).join(', ')
  return values.length < (group.item_count ?? values.length) ? `${text}${text ? ', ' : ''}…` : text
}
export function groupData(response) {
  if (response.data?.success !== true || !response.data.data) throw new Error(tr('组服务响应无效'))
  return response.data.data
}
export function groupError(error) {
  const code = error.response?.data?.code
  if (code === 'group_forbidden') return tr('仅管理员可以配置和使用用户组')
  if (code === 'group_not_found') return tr('组不存在或不可访问')
  if (code === 'group_conflict') return tr('组已被修改，请重新加载后再操作')
  if (code === 'group_name_exists') return tr('同类型组名称已存在')
  const message = error.response?.data?.message || error.message
  const entry = message?.match(/^第 (\d+) 条内容格式无效：(.*)$/s)
  if (entry) return tr('第 {0} 条内容格式无效：{1}', [entry[1], entry[2]])
  const port = message?.match(/^端口片段无效：(.*)$/s)
  if (port) return tr('端口片段无效：{0}', [port[1]])
  return message ? tr(message) : tr('操作失败，请稍后重试')
}
