export function defaultPage(access) {
  if (access?.role === 1) return '/'
  if (access?.read_results) return '/task'
  if (access?.access_analysis) return '/analysis/scan'
  if (access?.read_audit) return '/audit'
  if (access?.create_scan) return '/create_scan'
  return '/user/info'
}

export function canAccessPage(access, path) {
  if (!access) return false
  path = path.replace(/\/+$/, '') || '/'
  if (path === '/admin/backups' || path === '/data/backups/postgresql') return access.role === 1 && access.backup_management !== false
  if (access.role === 1) return true
  if (['/admin', '/setting', '/scanner', '/llm', '/data', '/logs', '/requests', '/health']
    .some(prefix => path === prefix || path.startsWith(`${prefix}/`))) return false
  if (path === '/analysis/performance' || path.startsWith('/analysis/performance/')) return false
  if (path === '/analysis' || path.startsWith('/analysis/')) return Boolean(access.access_analysis)
  if (['/user/info', '/user/security', '/user/groups', '/notifications', '/oidc/reauth-complete'].includes(path)) return true
  if (path === '/create_scan') return Boolean(access.create_scan)
  if (path === '/audit') return Boolean(access.read_audit)
  if (path === '/') return false
  if (path === '/domain-discovery' || path.startsWith('/domain-discovery/scopes/') || path.startsWith('/domains/')) return false
  if (path === '/task' || path.startsWith('/task/')
    || path === '/search.html' || path === '/asset' || path === '/asset.html') return Boolean(access.read_results)
  return Boolean(access.legacy_user) && (['/monitor', '/open-platform',
    '/developer/open-api', '/reports', '/open-source'].includes(path)
    || path.startsWith('/reports/') || path.startsWith('/open-platform/'))
}
