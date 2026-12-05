<script setup>
import { computed, ref } from 'vue'
import { tr } from '../i18n/index.js'
import { rolePermissions } from '@/utils/userAccess.js'

const form = defineModel({ type: Object, required: true })
const props = defineProps({
  scanners: { type: Array, required: true },
  scanOnly: Boolean,
  createMode: Boolean,
  scannersLoading: Boolean,
  scannersFailed: Boolean,
})
const emit = defineEmits(['retryScanners'])
const available = computed(() => rolePermissions(form.value.role))
const withScan = computed(() => form.value.permissions.includes('create_scan'))
const withAudit = computed(() => form.value.role === 4)
const advanced = ref(false)
const allPermissions = computed(() => available.value.length > 0 && available.value.every(item => form.value.permissions.includes(item.id)))
const allScanners = computed(() => props.scanners.length > 0 && props.scanners.every(item => form.value.scanners.includes(item.scanner_id)))
function togglePermissions() {
  form.value.permissions = allPermissions.value ? [] : available.value.map(item => item.id)
}
function toggleScanners() {
  form.value.scanners = allScanners.value ? [] : props.scanners.map(item => item.scanner_id)
}

</script>

<template>
  <div class="divider my-2"></div>
  <fieldset class="fieldset">
    <div class="flex items-center justify-between gap-2"><span class="fieldset-legend">{{ tr('允许的操作') }}</span><button type="button" class="btn btn-ghost btn-xs" @click="togglePermissions">{{ allPermissions ? tr('取消全选') : tr('选择全部') }}</button></div>
    <div class="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
    <label v-for="permission in available" :key="permission.id" class="label">
      <input v-model="form.permissions" class="checkbox checkbox-sm" type="checkbox" :value="permission.id" />
      {{ tr(permission.label) }}
    </label>
    </div>
    <p class="text-xs opacity-60">{{ tr('全局搜索与访问所有资产详情分别授权；仅有全局搜索权限时，其他用户的资产详情和图标可能无法查看。') }}</p>
  </fieldset>
  <div v-if="form.role !== 4 && (!scanOnly || withScan)" class="divider my-2"></div>
  <fieldset v-if="form.role !== 4 && (!scanOnly || withScan)" class="fieldset">
    <div class="flex items-center justify-between gap-2"><span class="fieldset-legend">{{ tr('授权扫描器') }}</span><button type="button" class="btn btn-ghost btn-xs" :disabled="!scanners.length || scannersLoading || scannersFailed" @click="toggleScanners">{{ allScanners ? tr('取消全选') : tr('选择全部') }}</button></div>
    <p v-if="withScan" class="text-xs opacity-60">{{ tr('未选择扫描器时，可使用所有有权访问的扫描器。') }}</p>
    <p v-if="scannersLoading" class="skeleton h-10 w-full"></p>
    <div v-else-if="scannersFailed" class="flex flex-wrap items-center gap-2" role="status">
      <span>{{ tr('扫描器列表加载失败') }}</span>
      <button type="button" class="btn btn-sm btn-ghost" @click="emit('retryScanners')">{{ tr('重试') }}</button>
    </div>
    <div v-else class="grid max-h-36 gap-2 overflow-auto sm:grid-cols-2">
      <label v-for="node in scanners" :key="node.scanner_id" class="label min-w-0">
        <input v-model="form.scanners" type="checkbox" class="checkbox checkbox-sm" :value="node.scanner_id" />
        <span class="truncate" :title="node.scanner_id">{{ node.name || node.scanner_id }}</span>
      </label>
    </div>
  </fieldset>
  <div v-if="createMode && (withScan || withAudit)" class="flex justify-end border-t border-base-300 pt-3 mt-3"><button type="button" class="btn btn-ghost btn-sm" :aria-expanded="advanced" @click="advanced = !advanced">{{ tr('高级设置') }} <span aria-hidden="true">{{ advanced ? '−' : '+' }}</span></button></div>
  <Transition name="advanced">
  <div v-show="!createMode || (advanced && (withScan || withAudit))" class="advanced-content">
  <div v-if="withScan" class="grid gap-2 sm:grid-cols-2">
    <p class="text-xs opacity-60 sm:col-span-2">{{ tr('CIDR 和域名均留空时不限目标。扫描模式和端口范围留空、配额填 0 时，对应项目不限。') }}</p>
    <label class="fieldset"><span class="fieldset-legend">{{ tr('授权 CIDR') }}</span><textarea v-model="form.targetCidrs" class="textarea textarea-bordered w-full font-mono" placeholder="192.0.2.0/24"></textarea></label>
    <label class="fieldset"><span class="fieldset-legend">{{ tr('授权域名') }}</span><textarea v-model="form.domains" class="textarea textarea-bordered w-full font-mono" placeholder="example.org"></textarea></label>
    <label class="fieldset sm:col-span-2"><span class="fieldset-legend">{{ tr('授权扫描模式') }}</span><input v-model="form.profiles" class="input input-bordered w-full font-mono" placeholder="port_only, dns_records" /></label>
    <label class="fieldset"><span class="fieldset-legend">{{ tr('最高优先级') }}</span><input v-model.number="form.maxPriority" class="input input-bordered w-full" type="number" min="0" max="4" required /></label>
    <label class="fieldset"><span class="fieldset-legend">{{ tr('每任务最多目标数') }}</span><input v-model.number="form.maxTargets" class="input input-bordered w-full" type="number" min="0" max="65536" required /></label>
    <label class="fieldset sm:col-span-2"><span class="fieldset-legend">{{ tr('授权端口范围') }}</span><input v-model="form.portRanges" class="input input-bordered w-full font-mono" placeholder="53, 80, 443, 8000-8010" /></label>
    <label class="fieldset"><span class="fieldset-legend">{{ tr('每任务最多端口数') }}</span><input v-model.number="form.maxPorts" class="input input-bordered w-full" type="number" min="0" max="65535" required /></label>
    <label class="fieldset"><span class="fieldset-legend">{{ tr('最多未完成任务数') }}</span><input v-model.number="form.maxActive" class="input input-bordered w-full" type="number" min="0" max="100" required /></label>
    <label class="fieldset"><span class="fieldset-legend">{{ tr('每 24 小时最多任务数') }}</span><input v-model.number="form.tasksPerDay" class="input input-bordered w-full" type="number" min="0" max="10000" required /></label>
  </div>
  <label v-if="withAudit" class="fieldset"><span class="fieldset-legend">{{ tr('授权审计类别') }}</span><input v-model="form.auditCategories" class="input input-bordered w-full font-mono" placeholder="authorization, user_security, task" /><span class="text-xs opacity-60">{{ tr('留空时允许所有审计类别。') }}</span></label>
  <label v-if="!createMode" class="fieldset"><span class="fieldset-legend">{{ tr('到期时间（RFC3339，可留空）') }}</span><input v-model="form.expiresAt" class="input input-bordered w-full" placeholder="2027-01-01T00:00:00+08:00" /></label>
  </div>
  </Transition>
</template>

<style scoped>
.advanced-content { display: grid; grid-template-rows: 1fr; }
.advanced-enter-active, .advanced-leave-active { transition: opacity 220ms ease, transform 220ms ease; }
.advanced-enter-from, .advanced-leave-to { opacity: 0; transform: translateY(-0.5rem); }
@media (prefers-reduced-motion: reduce) { .advanced-enter-active, .advanced-leave-active { transition: none; } }
</style>
