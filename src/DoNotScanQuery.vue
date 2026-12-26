<script setup>
import { onMounted, ref } from 'vue'
import { Ban, CheckCircle2, Clock3, Search, ShieldQuestion, XCircle } from '@lucide/vue'
import { tr } from './i18n/index.js'
import { formatDateTime as formatSystemDateTime } from './i18n/time.js'
import AppAlert from './components/AppAlert.vue'
import ThemeToggle from '@/components/ThemeToggle.vue'
import { requestStatusLabel, userTypeLabel, validateDoNotScanQuery } from './utils/doNotScan.js'
import http from './utils/http'

const requestId = ref('')
const contactEmail = ref('')

const statusLoading = ref(true)
const featureEnabled = ref(true)
const statusError = ref('')

const querying = ref(false)
const result = ref(null)
const alertState = ref({ visible: false, id: 0, type: 'error', title: '', description: '' })

function showAlert(type, title, description = '') {
  alertState.value = {
    visible: true,
    id: alertState.value.id + 1,
    type,
    title,
    description,
  }
}

function closeAlert() {
  alertState.value.visible = false
}

function statusBadgeClass(status) {
  if (status === 'approved') return 'badge-success'
  if (status === 'rejected') return 'badge-error'
  return 'badge-warning'
}

async function loadFeatureStatus() {
  statusLoading.value = true
  statusError.value = ''
  try {
    const response = await http.get('/api/do-not-scan/status', { timeout: 10000 })
    featureEnabled.value = response.data?.data?.enabled !== false
  } catch {
    statusError.value = tr('功能状态加载失败，请检查网络或稍后重试。')
  } finally {
    statusLoading.value = false
  }
}

async function handleQuery() {
  if (querying.value || !featureEnabled.value) return
  closeAlert()

  const validation = validateDoNotScanQuery({
    id: requestId.value,
    contactEmail: contactEmail.value,
  })
  if (!validation.valid) {
    showAlert('error', tr('查询条件无效'), validation.message)
    return
  }

  querying.value = true
  try {
    const response = await http.post(
      '/api/do-not-scan/requests/query',
      validation.payload,
      { validateStatus: () => true },
    )

    if (response.status === 200 && response.data?.success && response.data?.data) {
      result.value = response.data.data
      return
    }

    result.value = null
    if (response.status === 403 && response.data?.code === 'do_not_scan_disabled') {
      featureEnabled.value = false
      return
    }
    showAlert(
      'error',
      response.data?.message || tr('查询申请失败'),
      response.data?.description || '',
    )
  } catch {
    result.value = null
    showAlert('error', tr('查询申请失败'), tr('请检查网络连接后重试。'))
  } finally {
    querying.value = false
  }
}

onMounted(() => {
  const params = new URLSearchParams(window.location.search)
  const initialId = params.get('id')?.trim()
  if (initialId) requestId.value = initialId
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

      <div v-else class="w-full max-w-2xl space-y-5">
        <div class="card card-lg overflow-hidden border-base-300 bg-base-100 card-border">
          <div class="border-b border-dashed border-base-300 px-6 py-5">
            <div class="flex items-center gap-2.5">
              <ShieldQuestion class="size-5 shrink-0 text-primary" aria-hidden="true" />
              <h1 class="text-xl font-bold tracking-wide">{{ tr("不要扫描申请查询") }}</h1>
            </div>
            <p class="mt-1.5 text-sm text-base-content/70">
              {{ tr("输入提交后获得的申请编号（ID）以及提交时填写的联系邮箱，即可查询当前审核进度与结果。") }}
            </p>
          </div>

          <form class="card-body gap-4" @submit.prevent="handleQuery">
            <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <fieldset class="fieldset">
                <legend class="fieldset-legend text-sm font-semibold">
                  {{ tr("申请编号") }} <span class="text-error">*</span>
                </legend>
                <input
                  v-model="requestId"
                  type="text"
                  required
                  class="input input-bordered w-full font-mono text-sm"
                  placeholder="019c0000-0000-7000-8000-000000000001"
                >
              </fieldset>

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
              </fieldset>
            </div>

            <div class="card-actions items-center justify-between gap-3 pt-1">
              <div class="flex flex-wrap items-center gap-4 text-sm">
                <a href="/do-not-scan" class="link link-hover opacity-75">{{ tr("提交不要扫描申请") }}</a>
                <a href="/login" class="link link-hover opacity-75">{{ tr("返回登录") }}</a>
              </div>
              <button type="submit" class="btn btn-neutral gap-1.5" :disabled="querying">
                <Search class="size-4" aria-hidden="true" />
                {{ querying ? tr("查询中...") : tr("查询申请") }}
              </button>
            </div>
          </form>
        </div>

        <div v-if="result" class="card card-lg border-base-300 bg-base-100 card-border">
          <div class="card-body gap-4">
            <div class="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 class="text-lg font-bold">{{ result.title }}</h2>
                <p class="mt-0.5 font-mono text-xs opacity-60">{{ result.id }}</p>
              </div>
              <span class="badge gap-1.5" :class="statusBadgeClass(result.status)">
                <CheckCircle2 v-if="result.status === 'approved'" class="size-3.5" aria-hidden="true" />
                <XCircle v-else-if="result.status === 'rejected'" class="size-3.5" aria-hidden="true" />
                <Clock3 v-else class="size-3.5" aria-hidden="true" />
                {{ requestStatusLabel(result.status) }}
              </span>
            </div>

            <div
              role="status"
              class="alert text-sm"
              :class="result.status === 'approved' ? 'alert-success' : result.status === 'rejected' ? 'alert-error' : 'alert-warning'"
            >
              <span>
                {{ result.status === 'approved'
                  ? tr("该申请已审核通过，所提交的目标已正式纳入系统排除名单。")
                  : result.status === 'rejected'
                    ? tr("该申请未通过管理员审核，对应目标未被纳入排除名单。")
                    : tr("该申请正在等待管理员审核，通过后才会纳入排除名单。") }}
              </span>
            </div>

            <div class="grid grid-cols-1 gap-3 rounded-box border border-base-300 bg-base-200/50 p-4 text-sm sm:grid-cols-2">
              <div>
                <div class="text-xs opacity-65">{{ tr("联系邮箱") }}</div>
                <div class="mt-0.5 font-medium break-all">{{ result.contact_email }}</div>
              </div>
              <div>
                <div class="text-xs opacity-65">{{ tr("用户类型") }}</div>
                <div class="mt-0.5 font-medium">{{ userTypeLabel(result.user_type) }}</div>
              </div>
              <div>
                <div class="text-xs opacity-65">{{ tr("提交时间") }}</div>
                <div class="mt-0.5">{{ formatSystemDateTime(result.created_at) }}</div>
              </div>
              <div>
                <div class="text-xs opacity-65">{{ tr("审核时间") }}</div>
                <div class="mt-0.5">{{ result.reviewed_at ? formatSystemDateTime(result.reviewed_at) : '—' }}</div>
              </div>
            </div>

            <div v-if="result.review_note" class="rounded-box border border-base-300 bg-base-200/40 p-3.5 text-sm">
              <div class="text-xs font-semibold opacity-70">{{ tr("审核备注") }}</div>
              <p class="mt-1 whitespace-pre-wrap break-words">{{ result.review_note }}</p>
            </div>

            <div class="space-y-3">
              <div>
                <div class="mb-1.5 text-xs font-semibold opacity-70">
                  {{ tr("IP / CIDR 目标") }} ({{ result.ip_targets?.length || 0 }})
                </div>
                <div v-if="result.ip_targets?.length" class="flex flex-wrap gap-1.5">
                  <span v-for="target in result.ip_targets" :key="target" class="badge badge-outline font-mono text-xs">{{ target }}</span>
                </div>
                <p v-else class="text-xs opacity-55">{{ tr("无") }}</p>
              </div>

              <div>
                <div class="mb-1.5 text-xs font-semibold opacity-70">
                  {{ tr("域名目标") }} ({{ result.domain_targets?.length || 0 }})
                </div>
                <div v-if="result.domain_targets?.length" class="flex flex-wrap gap-1.5">
                  <span v-for="target in result.domain_targets" :key="target" class="badge badge-outline font-mono text-xs">{{ target }}</span>
                </div>
                <p v-else class="text-xs opacity-55">{{ tr("无") }}</p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </main>

    <footer class="footer footer-center bg-neutral p-4 text-neutral-content sm:footer-horizontal">
      <aside>
        <p>Copyright © 2026 - All right reserved by Abdc.world</p>
      </aside>
    </footer>
  </div>
</template>
