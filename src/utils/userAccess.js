export const userRoles = [
  { id: 2, label: '普通用户' },
  { id: 3, label: '只读用户' },
  { id: 4, label: '审计用户' },
]
const permissions = [
  { id: 'read_results', label: '读取本人任务与结果', roles: [2, 3] },
  { id: 'read_web_detection', label: '查看技术识别', roles: [2, 3] },
  { id: 'read_service_identification', label: '查看服务识别', roles: [2, 3] },
  { id: 'search_all_data', label: '访问所有测绘数据', roles: [2, 3] },
  { id: 'read_all_assets', label: '访问所有资产详情', roles: [2, 3] },
  { id: 'access_analysis', label: '访问平台数据分析', roles: [2, 3] },
  { id: 'create_scan', label: '创建扫描', roles: [2] },
  { id: 'cancel_scan', label: '取消本人扫描', roles: [2] },
  { id: 'retry_scan', label: '重试本人扫描', roles: [2] },
  { id: 'export_results', label: '导出本人扫描结果', roles: [2, 3] },
  { id: 'read_audit', label: '读取审计日志', roles: [4] },
  { id: 'export_audit', label: '导出审计日志', roles: [4] },
]

export function rolePermissions(role) {
  return permissions.filter(permission => permission.roles.includes(role))
}

export function accessForm(role, policy) {
  const canCreateScan = policy?.permissions?.includes('create_scan')
  return {
    role,
    permissions: [...(policy ? (policy.permissions || []) : rolePermissions(role).filter(permission => !['search_all_data', 'read_all_assets', 'access_analysis'].includes(permission.id)).map(permission => permission.id))],
    scanners: [...(policy?.scanners || [])],
    targetCidrs: (policy?.target_cidrs || []).join('\n'),
    domains: (policy?.domains || []).join('\n'),
    profiles: (policy?.profiles || []).join('\n'),
    auditCategories: (policy?.audit_categories || []).join('\n'),
    maxPriority: canCreateScan ? policy.max_priority : 4,
    maxTargets: policy?.max_targets ?? 0,
    maxPorts: policy?.max_ports ?? 0,
    portRanges: (policy?.port_ranges || []).join(', '),
    maxActive: policy?.max_active_tasks ?? 0,
    tasksPerDay: policy?.tasks_per_day ?? 0,
    expiresAt: policy?.expires_at || '',
  }
}

function entries(input) {
  return [...new Set(input.split(/[\s,]+/).filter(Boolean))]
}

export function accessPolicy(current) {
  const withScan = current.permissions.includes('create_scan')
  const withAudit = current.role === 4
  return {
    permissions: current.permissions,
    expires_at: current.expiresAt.trim() || null,
    target_cidrs: withScan ? entries(current.targetCidrs) : [],
    domains: withScan ? entries(current.domains) : [],
    scanners: withScan || current.role !== 4 ? current.scanners : [],
    profiles: withScan ? entries(current.profiles) : [],
    max_priority: withScan ? current.maxPriority : 0,
    max_targets: withScan ? current.maxTargets : 0,
    max_ports: withScan ? current.maxPorts : 0,
    port_ranges: withScan ? entries(current.portRanges) : [],
    max_active_tasks: withScan ? current.maxActive : 0,
    tasks_per_day: withScan ? current.tasksPerDay : 0,
    audit_categories: withAudit ? entries(current.auditCategories) : [],
  }
}
