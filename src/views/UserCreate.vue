<script setup>
import { computed, ref } from 'vue'
import { tr } from '../i18n/index.js'
import UserAccessFields from '@/components/UserAccessFields.vue'
import SystemDateTimeInput from '@/components/SystemDateTimeInput.vue'
import { localToIso } from '../i18n/time.js'
import http from '@/utils/http'
import { accessForm, accessPolicy, rolePermissions, userRoles } from '@/utils/userAccess.js'

const steps = ['基本信息', '权限控制', '创建']
const step = ref(0)
const transition = ref('forward')
const transitioning = ref(false)
const form = ref({ username: '', email: '', password: '', role: 2 })
const access = ref(accessForm(form.value.role))
const expiryLocal = ref('')
function updateExpiry(value) {
  expiryLocal.value = value
  if (!value) { access.value.expiresAt = ''; return }
  try { access.value.expiresAt = localToIso(value) } catch { access.value.expiresAt = value }
}
const showPassword = ref(false)
const scanners = ref([])
const scannerStatus = ref('idle')
const scannersInitialized = ref(false)
const error = ref('')
const saving = ref(false)
const created = ref(false)
const basicsChecked = ref(false)
const basicErrors = computed(() => ({
  username: /^[\p{L}\p{N}_.-]{3,64}$/u.test(form.value.username.trim()) ? '' : tr('用户名需为 3-64 个字母、数字、下划线、连字符或点'),
  email: !form.value.email.trim() || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.value.email.trim()) ? '' : tr('请输入有效的邮箱地址'),
  expiresAt: !access.value.expiresAt.trim() || (/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/i.test(access.value.expiresAt.trim()) && Date.parse(access.value.expiresAt.trim()) > Date.now()) ? '' : tr('请输入晚于当前时间的 RFC3339 到期时间。'),
  password: [...form.value.password].length >= 12 && [...form.value.password].length <= 256 ? '' : tr('密码长度必须为 12-256 个字符'),
}))

const policy = computed(() => accessPolicy(access.value))
const selectedPermissions = computed(() => rolePermissions(form.value.role)
  .filter(permission => policy.value.permissions.includes(permission.id)))
const roleLabel = computed(() => userRoles.find(role => role.id === form.value.role).label)

async function loadScanners() {
  if (scannerStatus.value === 'loading') return
  scannerStatus.value = 'loading'
  try {
    const response = await http.get('/api/scanner/list')
    if (!Array.isArray(response.data?.data)) throw new Error('invalid scanner list')
    scanners.value = response.data.data
    if (!scannersInitialized.value) {
      access.value.scanners = scanners.value.map(node => node.scanner_id)
      scannersInitialized.value = true
    }
    scannerStatus.value = 'ready'
  } catch {
    scannerStatus.value = 'error'
  }
}

function moveTo(nextStep) {
  error.value = ''
  transition.value = nextStep > step.value ? 'forward' : 'backward'
  transitioning.value = true
  step.value = nextStep
}

function stepEntered(panel) {
  transitioning.value = false
  panel.querySelector('h2')?.focus()
}

function checkPermissions() {
  const { permissions, expires_at: expiresAt } = policy.value
  if (permissions.includes('retry_scan') && !permissions.includes('create_scan')) {
    return tr('重试扫描需要创建扫描权限')
  }
  if (permissions.includes('read_web_detection') && !permissions.includes('read_results')) {
    return tr('查看技术识别需要读取结果权限')
  }
  if (permissions.includes('read_service_identification') && !permissions.includes('read_results') && !permissions.includes('access_analysis')) {
    return tr('查看服务识别需要读取结果或平台数据分析权限')
  }
  if (permissions.includes('search_all_data') && !permissions.includes('read_results')) {
    return tr('访问所有测绘数据需要读取结果权限')
  }
  if (permissions.includes('read_all_assets') && !permissions.includes('read_results')) {
    return tr('访问所有资产详情需要读取结果权限')
  }
  if (permissions.includes('export_results') && !permissions.includes('read_results')) {
    return tr('导出结果需要读取结果权限')
  }
  if (permissions.includes('export_audit') && !permissions.includes('read_audit')) {
    return tr('导出审计需要读取审计权限')
  }
  if (expiresAt && (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/i.test(expiresAt)
    || !(Date.parse(expiresAt) > Date.now()))) {
    return tr('请输入晚于当前时间的 RFC3339 到期时间。')
  }
  return ''
}

async function advance() {
  if (saving.value || transitioning.value || created.value) return
  if (step.value === 0) {
    basicsChecked.value = true
    if (Object.values(basicErrors.value).some(Boolean)) return
    if (access.value.role !== form.value.role) {
      const expiresAt = access.value.expiresAt
      access.value = accessForm(form.value.role)
      access.value.expiresAt = expiresAt
      if (scannersInitialized.value) access.value.scanners = scanners.value.map(node => node.scanner_id)
    }
    if (form.value.role === 2 && scannerStatus.value !== 'ready') void loadScanners()
    moveTo(1)
    return
  }
  if (step.value === 1) {
    error.value = checkPermissions()
    if (!error.value) moveTo(2)
    return
  }

  saving.value = true
  error.value = ''
  try {
    const response = await http.post('/api/admin/users', {
      username: form.value.username.trim(),
      email: form.value.email.trim() || null,
      password: form.value.password,
      role: form.value.role,
      policy: policy.value,
    })
    if (response.data?.success !== true) throw new Error('invalid create user response')
    form.value.password = ''
    created.value = true
  } catch (failure) {
    error.value = failure.response?.data?.error?.message
      || failure.response?.data?.message
      || tr('创建用户失败，请稍后重试。')
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <main class="page-shell">
    <div class="w-full">
      <header class="mb-5 flex items-center justify-between gap-4">
        <h1 class="page-title">{{ tr('创建用户') }}</h1>
        <RouterLink to="/admin/users" class="btn btn-ghost btn-sm">{{ tr('返回用户管理') }}</RouterLink>
      </header>

      <form novalidate class="rounded-box border border-base-300 bg-base-100" @submit.prevent="advance">
        <ol :aria-label="tr('创建用户')" :class="transition" class="steps steps-horizontal w-full border-b border-base-300 px-4 pb-5 pt-4 text-sm sm:px-8">
          <li
            v-for="(label, index) in steps"
            :key="label"
            class="step"
            :class="{ 'step-primary': index <= step }"
            :aria-current="index === step ? 'step' : undefined"
          >
            {{ tr(label) }}
          </li>
        </ol>

        <div class="min-h-72 px-4 py-5 sm:px-8">
          <Transition :name="transition" mode="out-in" @after-enter="stepEntered">
            <section v-if="step === 0" key="basic">
              <h2 tabindex="-1" class="mb-3 text-lg font-semibold focus:outline-none">{{ tr('基本信息') }}</h2>
              <div class="grid gap-3 sm:grid-cols-2">
                <label class="fieldset">
                  <span class="fieldset-legend">{{ tr('用户名') }}</span>
                  <input v-model="form.username" class="input w-full" :class="{ 'input-error': basicsChecked && basicErrors.username, 'input-success': basicsChecked && !basicErrors.username && form.username.trim() }" :aria-invalid="basicsChecked && !!basicErrors.username" maxlength="64" autocomplete="off" required />
                  <Transition name="validator"><span v-if="basicsChecked && basicErrors.username" class="validator-hint text-error" role="alert">{{ basicErrors.username }}</span></Transition>
                </label>
                <label class="fieldset">
                  <span class="fieldset-legend">{{ tr('邮箱') }}</span>
                  <input v-model="form.email" class="input w-full" type="email" maxlength="320" autocomplete="off" :placeholder="tr('可选')" :class="{ 'input-error': basicsChecked && basicErrors.email, 'input-success': basicsChecked && !basicErrors.email && form.email.trim() }" :aria-invalid="basicsChecked && !!basicErrors.email" />
                  <Transition name="validator"><span v-if="basicsChecked && basicErrors.email" class="validator-hint text-error" role="alert">{{ basicErrors.email }}</span></Transition>
                </label>
                <div class="fieldset">
                  <label class="fieldset-legend" for="initial-user-password">{{ tr('初始密码') }}</label>
                  <div class="join w-full">
                    <input id="initial-user-password" v-model="form.password" :type="showPassword ? 'text' : 'password'" class="input join-item w-full" :class="{ 'input-error': basicsChecked && basicErrors.password, 'input-success': basicsChecked && !basicErrors.password && form.password.trim() }" :aria-invalid="basicsChecked && !!basicErrors.password" autocomplete="new-password" required />
                    <button type="button" class="btn join-item" @click="showPassword = !showPassword">{{ showPassword ? tr('隐藏') : tr('显示') }}</button>
                  </div>
                  <Transition name="validator"><span v-if="basicsChecked && basicErrors.password" class="validator-hint text-error" role="alert">{{ basicErrors.password }}</span></Transition>
                  <span class="label text-xs">{{ tr('12-256 个字符') }}</span>
                </div>
                <div class="fieldset">
                  <label for="user-expiry" class="fieldset-legend">{{ tr('到期时间（RFC3339，可留空）') }}</label>
                  <SystemDateTimeInput id="user-expiry" :model-value="expiryLocal" class="input w-full" :class="{ 'input-error': basicsChecked && basicErrors.expiresAt, 'input-success': basicsChecked && !basicErrors.expiresAt && access.expiresAt.trim() }" :aria-invalid="basicsChecked && !!basicErrors.expiresAt" @update:model-value="updateExpiry" />
                  <Transition name="validator"><span v-if="basicsChecked && basicErrors.expiresAt" class="validator-hint text-error" role="alert">{{ basicErrors.expiresAt }}</span></Transition>
                </div>
                <fieldset class="fieldset">
                  <legend class="fieldset-legend">{{ tr('角色') }}</legend>
                  <div class="flex flex-wrap items-center gap-4">
                    <label v-for="role in userRoles" :key="role.id" class="flex items-center gap-2 text-sm">
                      <input v-model="form.role" type="radio" name="new-user-role" class="radio radio-sm" :value="role.id" />
                      {{ tr(role.label) }}
                    </label>
                  </div>
                </fieldset>
              </div>
            </section>
            <section v-else-if="step === 1" key="access">
              <h2 tabindex="-1" class="mb-2 text-lg font-semibold focus:outline-none">{{ tr('权限控制') }}</h2>
              <p class="mb-3 text-sm text-base-content/70">{{ tr('新用户默认获得所选角色的全部可授予权限。') }}</p>
              <UserAccessFields
                v-model="access"
                :scanners="scanners"
                scan-only
                create-mode
                :scanners-loading="scannerStatus === 'loading'"
                :scanners-failed="scannerStatus === 'error'"
                @retry-scanners="loadScanners"
              />
            </section>
            <section v-else key="create">
              <h2 tabindex="-1" class="mb-3 text-lg font-semibold focus:outline-none">{{ tr('创建') }}</h2>
              <div v-if="created" class="alert alert-success" role="status">
                <div>
                  <p class="font-semibold">{{ tr('用户已创建') }}</p>
                  <p>{{ tr('{0} 现在可以登录系统。', [form.username.trim()]) }}</p>
                </div>
              </div>
              <dl v-else class="grid gap-4 sm:grid-cols-2">
                <div>
                  <dt class="text-sm text-base-content/70">{{ tr('用户名') }}</dt>
                  <dd class="mt-1 break-all font-medium">{{ form.username.trim() }}</dd>
                </div>
                <div>
                  <dt class="text-sm text-base-content/70">{{ tr('角色') }}</dt>
                  <dd class="mt-1 font-medium">{{ tr(roleLabel) }}</dd>
                </div>
                <div v-if="form.email.trim()">
                  <dt class="text-sm text-base-content/70">{{ tr('邮箱') }}</dt>
                  <dd class="mt-1 break-all">{{ form.email.trim() }}</dd>
                </div>
                <div v-if="policy.expires_at">
                  <dt class="text-sm text-base-content/70">{{ tr('到期时间（RFC3339，可留空）') }}</dt>
                  <dd class="mt-1 break-all">{{ policy.expires_at }}</dd>
                </div>
                <div v-if="form.role !== 4 && policy.permissions.includes('create_scan')" class="sm:col-span-2">
                  <dt class="text-sm text-base-content/70">{{ tr('授权扫描器') }}</dt>
                  <dd v-if="policy.scanners.length" class="mt-2 flex flex-wrap gap-2">
                    <span v-for="id in policy.scanners" :key="id" class="badge badge-soft badge-primary h-auto py-1">{{ scanners.find(node => node.scanner_id === id)?.name || id }}</span>
                  </dd>
                  <dd v-else class="mt-1">{{ tr('所有有权访问的扫描器') }}</dd>
                </div>
                <div class="sm:col-span-2">
                  <dt class="text-sm text-base-content/70">{{ tr('允许的操作') }}</dt>
                  <dd v-if="selectedPermissions.length" class="mt-2 flex flex-wrap gap-2">
                    <span v-for="permission in selectedPermissions" :key="permission.id" class="badge badge-soft badge-primary h-auto py-1">
                      {{ tr(permission.label) }}
                    </span>
                  </dd>
                  <dd v-else class="mt-1">{{ tr('未授予操作权限') }}</dd>
                </div>
              </dl>
            </section>
          </Transition>
          <p v-if="error" class="alert alert-error mt-4" role="alert">{{ error }}</p>
        </div>

        <footer class="flex flex-wrap justify-end gap-2 border-t border-base-300 px-4 py-4 sm:px-8">
          <RouterLink v-if="created" to="/admin/users" class="btn btn-neutral">{{ tr('返回用户管理') }}</RouterLink>
          <template v-else>
            <button v-if="step > 0" type="button" class="btn btn-outline" :disabled="saving || transitioning" @click="moveTo(step - 1)">
              {{ tr('上一步') }}
            </button>
            <button type="submit" class="btn btn-neutral" :disabled="saving || transitioning">
              <span v-if="saving" class="loading loading-spinner loading-xs" aria-hidden="true"></span>
              {{ step === 2 ? tr('创建用户') : tr('下一步') }}
            </button>
          </template>
        </footer>
      </form>
    </div>
  </main>
</template>

<style scoped>
.validator-hint { visibility: visible; }
.input.input-success, .input.input-success:focus, :deep(.input.input-success), :deep(.input.input-success:focus) {
  --input-color: var(--color-success);
  border-color: var(--color-success);
  outline-color: var(--color-success);
}
.input.input-error, .input.input-error:focus, :deep(.input.input-error), :deep(.input.input-error:focus) {
  --input-color: var(--color-error);
  border-color: var(--color-error);
  outline-color: var(--color-error);
}
.input { transition: border-color 180ms ease, outline-color 180ms ease; }
.validator-enter-active, .validator-leave-active { transition: opacity 180ms ease, transform 180ms ease; }
.validator-enter-from, .validator-leave-to { opacity: 0; transform: translateY(-0.35rem); }
/* The primary layer grows from the left; reversing the size retracts it from the right. */
.steps :deep(.step)::before,
.steps :deep(.step)::after {
  background-color: var(--color-base-300);
  background-image: linear-gradient(var(--color-primary), var(--color-primary));
  background-size: 0% 100%;
  background-repeat: no-repeat;
  background-position: left center;
  border-color: var(--color-base-300);
  transition: background-size 500ms ease, color 200ms ease, border-color 200ms ease;
}
.steps :deep(.step-primary)::before,
.steps :deep(.step-primary)::after {
  background-size: 100% 100%;
}
.steps :deep(.step-primary)::after { border-color: var(--color-primary); }
.steps.forward :deep(.step)::after { transition-delay: 250ms; }
.steps.backward :deep(.step)::before { transition-delay: 250ms; }

.forward-enter-active,
.forward-leave-active,
.backward-enter-active,
.backward-leave-active {
  transition: opacity 140ms ease, transform 140ms ease;
}

.forward-enter-from,
.backward-leave-to {
  opacity: 0;
  transform: translateX(0.75rem);
}

.backward-enter-from,
.forward-leave-to {
  opacity: 0;
  transform: translateX(-0.75rem);
}

@media (prefers-reduced-motion: reduce) {
  .input, .validator-enter-active, .validator-leave-active, .steps :deep(.step)::before, .steps :deep(.step)::after { transition: none; }
  .forward-enter-active,
  .forward-leave-active,
  .backward-enter-active,
  .backward-leave-active {
    transition: none;
  }
}
</style>
