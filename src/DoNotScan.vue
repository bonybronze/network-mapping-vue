<script setup>
import { computed, onMounted, ref } from 'vue'
import { Ban, CheckCircle2, Globe, Network, ShieldAlert } from '@lucide/vue'
import { tr } from './i18n/index.js'
import AppAlert from './components/AppAlert.vue'
import ThemeToggle from '@/components/ThemeToggle.vue'
import HumanVerificationWidget from '@/components/HumanVerificationWidget.vue'
import { useTheme } from '@/composables/useTheme'
import { loginProof, parseHumanVerificationConfig, requiresHumanVerification } from './utils/humanVerification.js'
import { DO_NOT_SCAN_USER_TYPES, parseTargetLines, validateDoNotScanForm } from './utils/doNotScan.js'
import http from './utils/http'

const { resolvedTheme } = useTheme()

const title = ref('')
const ipTargetsText = ref('')
const domainTargetsText = ref('')
const contactEmail = ref('')
const userType = ref('enterprise')

const statusLoading = ref(true)
const featureEnabled = ref(true)
const statusError = ref('')

const verificationConfig = ref(null)
const verificationLoading = ref(true)
const verificationError = ref('')
const verificationToken = ref('')
const verificationWidget = ref(null)

const submitting = ref(false)
const submittedRecord = ref(null)
const alertState = ref({ visible: false, id: 0, type: 'error', title: '', description: '' })

const parsedIpTargets = computed(() => parseTargetLines(ipTargetsText.value))
const parsedDomainTargets = computed(() => parseTargetLines(domainTargetsText.value))
const verificationAction = computed(() => (
  verificationConfig.value?.actions?.includes('do_not_scan') ? 'do_not_scan' : 'login'
))
const verificationRequired = computed(() => (
  requiresHumanVerification(verificationConfig.value, verificationAction.value)
))
const canSubmit = computed(() => (
  featureEnabled.value
  && !!verificationConfig.value
  && !verificationLoading.value
  && !verificationError.value
  && (!verificationRequired.value || !!verificationToken.value)
))

function showAlert(type, message, description = '') {
  alertState.value = {
    visible: true,
    id: alertState.value.id + 1,
    type,
    title: message,
    description,
  }
}

function closeAlert() {
  alertState.value.visible = false
}

async function loadFeatureStatus() {
  statusLoading.value = true
  statusError.value = ''
  try {
    const response = await http.get('/api/do-not-scan/status', { timeout: 10000 })
    featureEnabled.value = Boolean(response.data?.data?.enabled)
    if (featureEnabled.value) {
      await loadVerificationConfig()
    } else {
      verificationLoading.value = false
    }
  } catch {
    statusError.value = tr('功能状态加载失败，请检查网络或稍后重试。')
    verificationLoading.value = false
  } finally {
    statusLoading.value = false
  }
}

async function loadVerificationConfig() {
  verificationLoading.value = true
  verificationError.value = ''
  verificationToken.value = ''
  verificationConfig.value = null
  try {
    const response = await http.get('/api/auth/human-verification', { timeout: 10000 })
    verificationConfig.value = parseHumanVerificationConfig(response.data)
  } catch {
    verificationError.value = tr('人机验证配置加载失败，请检查网络或稍后重试。')
  } finally {
    verificationLoading.value = false
  }
}

async function handleSubmit() {
  if (submitting.value || !canSubmit.value) return
  closeAlert()

  const validation = validateDoNotScanForm({
    title: title.value,
    ipTargetsText: ipTargetsText.value,
    domainTargetsText: domainTargetsText.value,
    contactEmail: contactEmail.value,
    userType: userType.value,
  })
  if (!validation.valid) {
    showAlert('error', tr('表单校验未通过'), validation.message)
    return
  }

  let proof = {}
  try {
    proof = loginProof(verificationConfig.value, verificationToken.value, verificationAction.value)
  } catch (error) {
    showAlert('error', tr('请先完成人机验证'), error?.message || '')
    return
  }

  verificationToken.value = ''
  submitting.value = true
  try {
    const response = await http.post(
      '/api/do-not-scan/requests',
      {
        ...validation.payload,
        ...proof,
      },
      { validateStatus: () => true },
    )

    if (response.status === 201 && response.data?.success) {
      submittedRecord.value = response.data.data
      title.value = ''
      ipTargetsText.value = ''
      domainTargetsText.value = ''
      contactEmail.value = ''
      userType.value = 'enterprise'
      return
    }

    if (response.status === 403 && response.data?.code === 'do_not_scan_disabled') {
      featureEnabled.value = false
      return
    }

    showAlert(
      'error',
      response.data?.message || tr('提交申请失败'),
      response.data?.description || '',
    )
  } catch {
    showAlert('error', tr('提交申请失败'), tr('请检查网络连接后重试。'))
  } finally {
    submitting.value = false
    if (!submittedRecord.value) {
      verificationWidget.value?.reset()
    }
  }
}

function submitAnother() {
  submittedRecord.value = null
  closeAlert()
  verificationToken.value = ''
  loadFeatureStatus()
}

onMounted(() => {
  loadFeatureStatus()
})
</script>

<template>
  <div class="flex min-h-screen flex-col bg-base-200 font-sans text-base-content">
    <AppAlert
      v-if="alertState.visible"
      :key="alertState.id"
      :type="alertState.type"
      :title="alertState.title"
      :description="alertState.description"
      :timeout="7000"
      @close="closeAlert"
    />

    <header class="flex items-center justify-between gap-4 px-4 pt-4 sm:px-8">
      <a
        href="/login"
        class="inline-flex items-center gap-2 text-sm font-bold tracking-wide text-base-content/80 transition-colors hover:text-base-content"
      >
        <span>Cyberspace Mapping</span>
        <span class="badge badge-warning badge-sm">{{ tr("实验性") }}</span>
      </a>
      <div class="flex items-center gap-2">
        <LanguageSelect />
        <ThemeToggle />
      </div>
    </header>

    <main class="flex grow items-center justify-center px-4 py-8 sm:px-6 sm:py-10">
      <div v-if="statusLoading" class="card card-lg w-full max-w-xl border-base-300 bg-base-100 card-border">
        <div class="card-body items-center py-12 text-center">
          <span class="loading loading-spinner loading-md" />
          <p class="mt-2 text-sm opacity-70">{{ tr("正在加载页面配置…") }}</p>
        </div>
      </div>

      <div v-else-if="statusError" class="card card-lg w-full max-w-xl border-base-300 bg-base-100 card-border">
        <div class="card-body items-center gap-4 py-10 text-center">
          <p class="text-sm text-error" role="alert">{{ statusError }}</p>
          <button type="button" class="btn btn-outline btn-sm" @click="loadFeatureStatus">
            {{ tr("重试") }}
          </button>
        </div>
      </div>

      <div v-else-if="!featureEnabled" class="card card-lg w-full max-w-xl border-base-300 bg-base-100 card-border">
        <div class="card-body items-center gap-4 py-10 text-center">
          <div class="flex size-14 items-center justify-center rounded-full bg-base-300 text-base-content/70">
            <Ban class="size-7" aria-hidden="true" />
          </div>
          <h1 class="text-xl font-bold">{{ tr("不要扫描功能已关闭") }}</h1>
          <p class="max-w-md text-sm text-base-content/70">
            {{ tr("管理员当前已关闭不要扫描申请与查询功能。如有需要，请联系站点管理员。") }}
          </p>
          <a href="/login" class="btn btn-neutral btn-sm mt-2">{{ tr("返回登录") }}</a>
        </div>
      </div>

      <div v-else-if="submittedRecord" class="card card-lg w-full max-w-xl border-base-300 bg-base-100 card-border">
        <div class="card-body items-center gap-4 text-center">
          <div class="flex size-14 items-center justify-center rounded-full bg-success/15 text-success">
            <CheckCircle2 class="size-8" aria-hidden="true" />
          </div>
          <h1 class="text-xl font-bold">{{ tr("不要扫描申请已提交") }}</h1>
          <p class="max-w-md text-sm text-base-content/70">
            {{ tr("您的申请已进入待审核队列。管理员审核通过后，所提交的目标才会正式纳入排除名单。") }}
          </p>

          <div class="w-full rounded-box border border-base-300 bg-base-200/60 p-4 text-left text-sm">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <span class="opacity-70">{{ tr("申请编号") }}</span>
              <code class="font-mono text-xs">{{ submittedRecord.id }}</code>
            </div>
            <div v-if="submittedRecord.ip_targets?.length" class="mt-3">
              <div class="mb-1 text-xs font-semibold opacity-70">{{ tr("已提交 IP / CIDR") }} ({{ submittedRecord.ip_targets.length }})</div>
              <div class="flex flex-wrap gap-1.5">
                <span v-for="item in submittedRecord.ip_targets" :key="item" class="badge badge-outline font-mono text-xs">{{ item }}</span>
              </div>
            </div>
            <div v-if="submittedRecord.domain_targets?.length" class="mt-3">
              <div class="mb-1 text-xs font-semibold opacity-70">{{ tr("已提交域名") }} ({{ submittedRecord.domain_targets.length }})</div>
              <div class="flex flex-wrap gap-1.5">
                <span v-for="item in submittedRecord.domain_targets" :key="item" class="badge badge-outline font-mono text-xs">{{ item }}</span>
              </div>
            </div>
          </div>

          <div class="card-actions mt-2 flex-wrap justify-center gap-3">
            <a :href="`/do-not-scan-query?id=${encodeURIComponent(submittedRecord.id)}`" class="btn btn-neutral">
              {{ tr("查询申请进度") }}
            </a>
            <button type="button" class="btn btn-outline" @click="submitAnother">
              {{ tr("继续提交新申请") }}
            </button>
            <a href="/login" class="btn btn-ghost">
              {{ tr("返回登录") }}
            </a>
          </div>
        </div>
      </div>

      <div v-else class="card card-lg w-full max-w-2xl overflow-hidden border-base-300 bg-base-100 card-border">
        <div class="border-b border-dashed border-base-300 px-6 py-5">
          <div class="flex items-center gap-2.5">
            <ShieldAlert class="size-5 shrink-0 text-primary" aria-hidden="true" />
            <h1 class="text-xl font-bold tracking-wide">{{ tr("不要扫描申请") }}</h1>
          </div>
          <p class="mt-1.5 text-sm text-base-content/70">
            {{ tr("填写需要排除扫描的 IPv4 / IPv6 / CIDR 或域名目标。提交后需经管理员后台审核通过，才会正式加入排除名单。") }}
          </p>
        </div>

        <form class="card-body gap-5" @submit.prevent="handleSubmit">
          <fieldset class="fieldset">
            <legend class="fieldset-legend text-sm font-semibold">
              {{ tr("标题") }} <span class="text-error">*</span>
            </legend>
            <input
              v-model="title"
              type="text"
              required
              maxlength="120"
              class="input input-bordered w-full"
              :placeholder="tr('例如：公司生产网段与对外业务域名排除扫描申请')"
            >
            <p class="label text-xs opacity-65">{{ tr("简要说明申请原因或所属资产范围（2～120 字）") }}</p>
          </fieldset>

          <div class="space-y-2">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <span class="text-sm font-semibold">
                {{ tr("目标输入栏") }} <span class="text-error">*</span>
              </span>
              <span class="text-xs opacity-65">{{ tr("请至少填写一个 IP/CIDR 或域名，每行一条或用逗号分隔") }}</span>
            </div>

            <div class="grid grid-cols-1 gap-4 md:grid-cols-2">
              <fieldset class="fieldset rounded-box border border-base-300 bg-base-200/40 p-3.5">
                <legend class="fieldset-legend flex w-full items-center justify-between gap-2 px-1 text-sm font-semibold">
                  <span class="inline-flex items-center gap-1.5">
                    <Network class="size-4 opacity-70" aria-hidden="true" />
                    {{ tr("IP / CIDR") }}
                  </span>
                  <span class="badge badge-ghost badge-sm font-mono">{{ parsedIpTargets.length }}</span>
                </legend>
                <textarea
                  v-model="ipTargetsText"
                  rows="6"
                  class="textarea textarea-bordered w-full font-mono text-sm"
                  placeholder="192.0.2.1&#10;198.51.100.0/24&#10;2001:db8::/48"
                />
                <p class="label whitespace-normal text-xs opacity-65">
                  {{ tr("支持 IPv4/IPv6 地址与网段（最多 100 条），单 IP 将自动规范为 /32 或 /128。") }}
                </p>
              </fieldset>

              <fieldset class="fieldset rounded-box border border-base-300 bg-base-200/40 p-3.5">
                <legend class="fieldset-legend flex w-full items-center justify-between gap-2 px-1 text-sm font-semibold">
                  <span class="inline-flex items-center gap-1.5">
                    <Globe class="size-4 opacity-70" aria-hidden="true" />
                    {{ tr("域名") }}
                  </span>
                  <span class="badge badge-ghost badge-sm font-mono">{{ parsedDomainTargets.length }}</span>
                </legend>
                <textarea
                  v-model="domainTargetsText"
                  rows="6"
                  class="textarea textarea-bordered w-full font-mono text-sm"
                  placeholder="example.com&#10;*.internal.example.org"
                />
                <p class="label whitespace-normal text-xs opacity-65">
                  {{ tr("精确规则仅匹配当前域名，*. 前缀匹配其下级子域名（最多 100 条）。") }}
                </p>
              </fieldset>
            </div>
          </div>

          <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <fieldset class="fieldset">
              <legend class="fieldset-legend text-sm font-semibold">
                {{ tr("联系邮箱") }} <span class="text-error">*</span>
              </legend>
              <input
                v-model="contactEmail"
                type="email"
                required
                maxlength="254"
                class="input input-bordered w-full"
                placeholder="security@example.com"
              >
              <p class="label text-xs opacity-65">{{ tr("用于管理员在必要时核实资产归属与反馈审核结果") }}</p>
            </fieldset>

            <fieldset class="fieldset">
              <legend class="fieldset-legend text-sm font-semibold">
                {{ tr("用户类型") }} <span class="text-error">*</span>
              </legend>
              <select v-model="userType" required class="select select-bordered w-full">
                <option v-for="option in DO_NOT_SCAN_USER_TYPES" :key="option.value" :value="option.value">
                  {{ option.label }}
                </option>
              </select>
              <p class="label text-xs opacity-65">{{ tr("请选择与目标资产归属方相符的身份类型") }}</p>
            </fieldset>
          </div>

          <div v-if="verificationLoading" class="text-sm opacity-70" role="status">
            {{ tr("正在加载人机验证配置…") }}
          </div>
          <div v-else-if="verificationError" class="flex flex-col gap-2">
            <p class="text-sm text-error" role="alert">{{ verificationError }}</p>
            <button type="button" class="btn btn-outline btn-sm self-start" @click="loadVerificationConfig">
              {{ tr("重试") }}
            </button>
          </div>
          <div v-else-if="verificationRequired" class="rounded-box border border-base-300 bg-base-200/40 p-4">
            <div class="mb-2 text-sm font-semibold">{{ tr("人机验证") }} <span class="text-error">*</span></div>
            <HumanVerificationWidget
              ref="verificationWidget"
              class="w-full"
              action="do_not_scan"
              :config="verificationConfig"
              :theme="resolvedTheme"
              :busy="submitting"
              @token="verificationToken = $event"
            />
          </div>

          <div class="card-actions items-center justify-between gap-3 pt-2">
            <div class="flex flex-wrap items-center gap-4 text-sm">
              <a href="/do-not-scan-query" class="link link-hover opacity-75">{{ tr("查询申请进度") }}</a>
              <a href="/login" class="link link-hover opacity-75">{{ tr("返回登录") }}</a>
            </div>
            <button
              type="submit"
              class="btn btn-neutral min-w-36"
              :disabled="submitting || !canSubmit"
            >
              {{ submitting ? tr("提交中...") : tr("提交申请") }}
            </button>
          </div>
        </form>
      </div>
    </main>

    <footer class="footer footer-center bg-neutral p-4 text-neutral-content sm:footer-horizontal">
      <aside>
        <p>Copyright © 2026 - All right reserved by Abdc.world</p>
      </aside>
    </footer>
  </div>
</template>
