<script setup>
import { computed } from 'vue'
import { tr } from '@/i18n/index.js'
import { formatDateTime as formatSystemDateTime } from '@/i18n/time.js'
import { rolePermissions } from '@/utils/userAccess.js'

const props = defineProps({
  role: { type: Number, default: null },
  policy: { type: Object, default: null },
  access: { type: Object, default: null },
  legacyUser: { type: Boolean, default: false },
})

const isAdmin = computed(() => props.role === 1)

const grantedPermissions = computed(() => {
  if (isAdmin.value || !props.role) return []
  const available = rolePermissions(props.role)
  if (props.policy && Array.isArray(props.policy.permissions)) {
    const allowed = new Set(props.policy.permissions)
    return available.filter((item) => allowed.has(item.id))
  }
  if (props.access) {
    return available.filter((item) => Boolean(props.access[item.id]))
  }
  if (props.legacyUser) {
    return available.filter((item) => !['search_all_data', 'read_all_assets', 'access_analysis'].includes(item.id))
  }
  return []
})

const constraints = computed(() => {
  if (isAdmin.value || !props.policy) return []
  const items = []
  if (props.policy.expires_at) {
    const date = new Date(props.policy.expires_at)
    const formatted = Number.isNaN(date.getTime()) ? props.policy.expires_at : formatSystemDateTime(date)
    items.push(`${tr('到期时间')}: ${formatted}`)
  }
  if (Array.isArray(props.policy.scanners) && props.policy.scanners.length) {
    items.push(`${tr('授权扫描器')}: ${props.policy.scanners.length}`)
  }
  if (Array.isArray(props.policy.target_cidrs) && props.policy.target_cidrs.length) {
    items.push(`${tr('授权 CIDR')}: ${props.policy.target_cidrs.length}`)
  }
  if (Array.isArray(props.policy.domains) && props.policy.domains.length) {
    items.push(`${tr('授权域名')}: ${props.policy.domains.length}`)
  }
  if (Array.isArray(props.policy.profiles) && props.policy.profiles.length) {
    items.push(`${tr('授权扫描模式')}: ${props.policy.profiles.join(', ')}`)
  }
  if (Array.isArray(props.policy.port_ranges) && props.policy.port_ranges.length) {
    items.push(`${tr('授权端口范围')}: ${props.policy.port_ranges.join(', ')}`)
  }
  if (Array.isArray(props.policy.audit_categories) && props.policy.audit_categories.length) {
    items.push(`${tr('授权审计类别')}: ${props.policy.audit_categories.join(', ')}`)
  }
  return items
})
</script>

<template>
  <fieldset class="fieldset min-w-0 sm:col-span-2">
    <legend class="fieldset-legend">{{ tr('权限') }}</legend>
    <div class="flex min-h-10 w-full flex-col justify-center gap-2 rounded-field bg-base-200 px-3 py-2 text-sm">
      <div v-if="isAdmin" class="flex flex-wrap items-center gap-2">
        <span class="badge badge-neutral badge-sm">{{ tr('全部系统权限') }}</span>
        <span class="text-xs opacity-65">{{ tr('管理员拥有全部功能与数据访问权限。') }}</span>
      </div>
      <div v-else class="flex flex-wrap items-center gap-1.5">
        <span v-if="legacyUser" class="badge badge-warning badge-soft badge-sm">{{ tr('旧版默认权限') }}</span>
        <span
          v-for="permission in grantedPermissions"
          :key="permission.id"
          class="badge badge-outline badge-sm"
        >{{ tr(permission.label) }}</span>
        <span v-if="!grantedPermissions.length && !legacyUser" class="text-xs opacity-60">{{ tr('暂无额外操作权限') }}</span>
      </div>
      <div v-if="constraints.length" class="flex flex-wrap gap-x-4 gap-y-1 border-t border-base-300/70 pt-1.5 text-xs opacity-70">
        <span v-for="item in constraints" :key="item" class="break-all">{{ item }}</span>
      </div>
    </div>
  </fieldset>
</template>
