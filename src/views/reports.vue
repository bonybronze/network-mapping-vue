<script setup>
import GroupValueInput from '@/components/GroupValueInput.vue'
import { tr } from '../i18n/index.js'

import { computed, onBeforeUnmount, onMounted, ref, watch, useId, inject } from 'vue'
import { useRouter } from 'vue-router'
import { CircleX, RotateCw, SquarePen } from '@lucide/vue'
import AppAlert from '@/components/AppAlert.vue'
import AutoTooltip from '@/components/AutoTooltip.vue'
import EmptyState from '@/components/EmptyState.vue'
import http from '@/utils/http'
import { useResourceEvents } from '@/composables/useResourceEvents.js'
import { timeSettings } from '../i18n/time.js'
import { defaultReportSubscriptions, reportDate, reportPeriod, reportPeriodTypes, reportStatuses, reportSubscriptionPayload, reportTypeLabel } from '@/utils/reports'

const formFieldId = useId()
const router = useRouter()
const isAdmin = inject('isAdmin', ref(false))
const pendingGroups = ref(0)
const reports = ref([])
const total = ref(0)
const page = ref(1)
const filter = ref('')
const loading = ref(true)
const error = ref('')
const forbidden = ref(false)
const alerts = ref([])
const generating = ref(false)
const generation = ref({ period_type: 'weekly', date: '' })
const settings = ref(null)
const settingsError = ref('')
const saving = ref('')
const plans = ref([])
const savedPlans = ref({})
const editingPlans = ref({})
const subscriptions = ref(defaultReportSubscriptions())
const savedSubscriptions = ref(JSON.stringify(defaultReportSubscriptions()))
const editingSubscriptions = ref(false)
const subscriptionError = ref('')
const savingSubscription = ref(false)
const pages = computed(() => Math.max(1, Math.ceil(total.value / 20)))
let controller
let disposed = false

function alert(type, title) {
  alerts.value.unshift({ id: crypto.randomUUID(), type, title, timeout: 7000 })
}

function formatClock(hour, minute) {
  return `${String(hour ?? 0).padStart(2, '0')}:${String(minute ?? 0).padStart(2, '0')}`
}

function recipientLabel(id) {
  const user = settings.value?.recipients?.find((item) => item.id === id)
  if (!user) return String(id)
  return user.email ? `${user.username} (${user.email})` : user.username
}

function toggleSubscriptionsEdit() {
  if (savingSubscription.value) return
  if (editingSubscriptions.value) {
    if (savedSubscriptions.value) subscriptions.value = JSON.parse(savedSubscriptions.value)
    editingSubscriptions.value = false
    return
  }
  editingSubscriptions.value = true
}

function togglePlanEdit(periodType) {
  if (saving.value === periodType) return
  if (editingPlans.value[periodType]) {
    const snapshot = savedPlans.value[periodType]
    if (snapshot) {
      const index = plans.value.findIndex((item) => item.period_type === periodType)
      if (index >= 0) plans.value[index] = JSON.parse(snapshot)
    }
    editingPlans.value = { ...editingPlans.value, [periodType]: false }
    return
  }
  editingPlans.value = { ...editingPlans.value, [periodType]: true }
}

async function loadReports({ silent = false } = {}) {
  controller?.abort()
  const request = new AbortController()
  controller = request
  if (!silent) loading.value = true
  try {
    const response = await http.get('/api/reports', { signal: request.signal, params: { page: page.value, ...(filter.value ? { period_type: filter.value } : {}) } })
    if (request.signal.aborted || disposed) return
    if (!response.data?.success) throw new Error(tr("报告列表加载失败"))
    reports.value = response.data.data.items
    total.value = response.data.data.total
    error.value = ''
    forbidden.value = false
  } catch (e) {
    if (request.signal.aborted || disposed) return
    forbidden.value = e.response?.status === 403
    error.value = e.response?.data?.message || tr("报告列表加载失败，请重试。")
  } finally {
    if (!request.signal.aborted && !disposed) {
      loading.value = false
    }
  }
}

async function loadSettings() {
  try {
    const response = await http.get('/api/report-schedules')
    if (disposed) return
    settings.value = response.data.data
    plans.value = response.data.data.schedules.map((s) => ({ ...s, recipient_ids: [...s.recipient_ids],
      bot_channels: (response.data.data.bot_channels || []).filter((c) => c.enabled && c.minimum_severity === 'warning')
        .map((c) => ({ ...c, selected: c.event_types.includes(`report.${s.period_type}`) })) }))
    const snapshots = {}
    const editingState = {}
    for (const plan of plans.value) {
      snapshots[plan.period_type] = JSON.stringify(plan)
      editingState[plan.period_type] = false
    }
    savedPlans.value = snapshots
    editingPlans.value = editingState
    settingsError.value = ''
  } catch (e) {
    if (!disposed) settingsError.value = e.response?.data?.message || tr("计划配置加载失败")
  }
}

async function loadSubscriptions() {
  try {
    const response = await http.get('/api/report-subscriptions')
    if (!disposed && response.data?.success) {
      subscriptions.value = { ...defaultReportSubscriptions(), ...response.data.data }
      savedSubscriptions.value = JSON.stringify(subscriptions.value)
      editingSubscriptions.value = false
      subscriptionError.value = ''
    }
  } catch (e) {
    if (!disposed) subscriptionError.value = e.response?.data?.message || tr("报告订阅加载失败")
  }
}

async function saveSubscriptions() {
  savingSubscription.value = true
  try {
    const response = await http.put('/api/report-subscriptions', reportSubscriptionPayload(subscriptions.value))
    if (response.data?.success) {
      subscriptions.value = { ...defaultReportSubscriptions(), ...response.data.data }
      savedSubscriptions.value = JSON.stringify(subscriptions.value)
    }
    editingSubscriptions.value = false
    alert('success', tr("报告订阅已保存"))
  } catch (e) {
    alert('error', e.response?.data?.message || tr("报告订阅保存失败"))
  } finally {
    savingSubscription.value = false
  }
}

function refresh() {
  loadReports()
  loadSubscriptions()
  if (isAdmin.value) loadSettings()
}

async function generate() {
  generating.value = true
  try {
    const response = await http.post('/api/reports/generate', { period_type: generation.value.period_type, ...(generation.value.date ? { date: generation.value.date } : {}) })
    await router.push(`/reports/${response.data.data.id}`)
  } catch (e) {
    alert('error', e.response?.data?.message || tr("生成请求失败"))
  } finally {
    generating.value = false
  }
}

async function savePlan(plan) {
  if (pendingGroups.value) return
  saving.value = plan.period_type
  try {
    await http.put(`/api/report-schedules/${plan.period_type}`, {
      enabled: plan.enabled, send_hour: Number(plan.send_hour), send_minute: Number(plan.send_minute),
      recipient_ids: plan.recipient_ids, expected_revision: plan.revision,
      bot_channels: plan.bot_channels.map(({ id, revision, selected }) => ({ id, revision, selected })),
    })
    alert('success', tr("报告计划已保存"))
    await loadSettings()
  } catch (e) {
    alert('error', e.response?.data?.message || tr("保存失败"))
    if (e.response?.status === 409) await loadSettings()
  } finally {
    saving.value = ''
  }
}

watch(isAdmin, (value) => { if (value) loadSettings() }, { immediate: true })
watch(() => timeSettings.timezone, () => { if (isAdmin.value) loadSettings() })

useResourceEvents('/api/reports/events', () => loadReports({ silent: true }))

watch(filter, () => { if (page.value !== 1) page.value = 1; else loadReports() })
watch(page, () => loadReports())
onMounted(async () => { await Promise.all([loadReports(), loadSubscriptions()]) })
onBeforeUnmount(() => { disposed = true; controller?.abort() })
</script>

<template>
  <div class="page-shell space-y-5">
    <AppAlert v-for="item in alerts" :key="item.id" v-bind="item" @close="alerts = alerts.filter((a) => a.id !== item.id)" />
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h1 class="page-title">{{ tr("报告中心") }}</h1>
        <p class="mt-1 text-sm text-base-content/60">
          <template v-if="isAdmin">{{ tr("管理员平台周报与月报 ·") }} {{ timeSettings.timezone }} {{ tr("· 归档后保留统计快照") }}</template>
          <template v-else>{{ tr("订阅报告并在站内接收生成通知 ·") }} {{ timeSettings.timezone }}</template>
        </p>
      </div>
      <button type="button" class="btn btn-sm btn-ghost" :disabled="loading" @click="refresh">
        <RotateCw :size="15" aria-hidden="true" />
        {{ tr("刷新") }}
      </button>
    </div>

    <EmptyState v-if="forbidden" type="error" :title="tr(&quot;仅管理员可以访问平台报告&quot;)" />
    <template v-else>
      <!-- 报告订阅 -->
      <div class="card gap-4 border border-base-300 bg-base-100 p-5">
        <div class="flex flex-wrap items-center justify-between gap-3 border-b border-base-300 pb-4">
          <div>
            <h2 class="text-lg font-semibold">{{ tr("报告订阅") }}</h2>
            <p class="mt-1 text-xs text-base-content/60">{{ tr("订阅后在站内通知中接收报告生成提醒，并可在报告中心查看对应周期的归档报告。邮件投递仍由管理员配置。") }}</p>
          </div>
          <button type="button" class="btn btn-ghost btn-sm shrink-0" :disabled="savingSubscription" @click="toggleSubscriptionsEdit">
            <CircleX v-if="editingSubscriptions" :size="15" aria-hidden="true" />
            <SquarePen v-else :size="15" aria-hidden="true" />
            {{ tr(editingSubscriptions ? '取消编辑' : '编辑配置') }}
          </button>
        </div>

        <Transition name="edit-fade" mode="out-in">
          <div v-if="editingSubscriptions" key="edit-subs" class="grid gap-3 sm:grid-cols-3">
            <label v-for="type in reportPeriodTypes" :key="type.value" class="flex min-h-10 cursor-pointer items-center gap-2 rounded-field border border-base-300 px-3 py-2 text-sm">
              <input v-model="subscriptions[type.value]" type="checkbox" class="checkbox checkbox-sm" />
              <span>{{ type.label }}</span>
            </label>
          </div>
          <div v-else key="view-subs" class="grid gap-3 sm:grid-cols-3">
            <div v-for="type in reportPeriodTypes" :key="type.value" class="flex min-h-10 items-center justify-between gap-2 rounded-field bg-base-200 px-3 py-2 text-sm">
              <span>{{ type.label }}</span>
              <span class="badge badge-sm" :class="subscriptions[type.value] ? 'badge-soft badge-success' : 'badge-ghost'">{{ tr(subscriptions[type.value] ? '已启用' : '未启用') }}</span>
            </div>
          </div>
        </Transition>

        <p v-if="subscriptionError" class="text-sm text-error">{{ subscriptionError }}</p>
        <Transition name="edit-bar">
          <div v-if="editingSubscriptions" class="flex justify-end border-t border-base-300 pt-4">
            <button type="button" class="btn btn-sm btn-neutral" :disabled="savingSubscription" @click="saveSubscriptions">
              <span v-if="savingSubscription" class="loading loading-spinner loading-xs" />
              {{ savingSubscription ? tr("保存中…") : tr("保存订阅") }}
            </button>
          </div>
        </Transition>
      </div>

      <!-- 手动生成 -->
      <div v-if="isAdmin" class="card gap-4 border border-base-300 bg-base-100 p-5">
        <div class="border-b border-base-300 pb-4">
          <h2 class="text-lg font-semibold">{{ tr("手动生成") }}</h2>
          <p class="mt-1 text-xs text-base-content/60">{{ tr("留空日期生成上一完整周期；指定日期生成该日期所在的完整周或月。生成后会通知已订阅的渠道，也可在详情页手动发送。") }}</p>
        </div>
        <form class="control-row flex flex-wrap items-end gap-3" @submit.prevent="generate">
          <fieldset class="fieldset min-w-0 w-full sm:w-auto">
            <legend class="fieldset-legend"><label :for="`${formFieldId}-1`" class="opacity-60">{{ tr("周期") }}</label></legend>
            <select :id="`${formFieldId}-1`" v-model="generation.period_type" class="select select-bordered w-full">
              <option value="daily">{{ tr("日报") }}</option>
              <option value="weekly">{{ tr("周报") }}</option>
              <option value="monthly">{{ tr("月报") }}</option>
            </select>
          </fieldset>
          <fieldset class="fieldset min-w-0 w-full sm:w-auto">
            <legend class="fieldset-legend"><label :for="`${formFieldId}-2`" class="opacity-60">{{ tr("周期内日期（可选）") }}</label></legend>
            <input :id="`${formFieldId}-2`" v-model="generation.date" type="date" class="input input-bordered w-full" />
          </fieldset>
          <button class="btn btn-neutral" :disabled="generating">
            <span v-if="generating" class="loading loading-spinner loading-xs" />
            {{ tr("生成报告") }}
          </button>
        </form>
      </div>

      <div v-if="isAdmin && settingsError" role="alert" class="alert alert-warning">
        <span>{{ settingsError }}</span>
        <button class="btn btn-sm" @click="loadSettings">{{ tr("重试") }}</button>
      </div>

      <!-- 自动报告计划 -->
      <div v-if="isAdmin && settings" class="space-y-4">
        <div v-if="!settings.analytics_ready" class="alert alert-warning"><span>{{ tr("分析快照尚未启用。请在") }}<router-link class="link" to="/setting/runtime">{{ tr("运行策略") }}</router-link>{{ tr("中选择 shadow 或 snapshot 并完成回填；报告会等待统计完整。") }}</span></div>
        <div v-if="!settings.mail_ready" class="alert alert-info"><span>{{ tr("手动发送完整报告邮件需要配置邮件渠道；飞书和 Telegram 通知可独立订阅。配置入口：") }}<router-link class="link" to="/setting/notifications">{{ tr("通知渠道") }}</router-link>。</span></div>
        <p v-if="settings.mail_images_ready === false" class="text-sm text-base-content/60">{{ tr("远程趋势图尚未启用，邮件仍包含文字统计。可在") }}<router-link class="link" to="/setting/runtime">{{ tr("运行策略 → 报告邮件") }}</router-link>{{ tr("中设置外部 HTTPS 地址并启用图片。") }}</p>

        <div class="grid gap-4 lg:grid-cols-2">
          <form v-for="plan in plans" :key="plan.period_type" class="card gap-4 border border-base-300 bg-base-100 p-5" @submit.prevent="savePlan(plan)">
            <div class="flex flex-wrap items-center justify-between gap-3 border-b border-base-300 pb-4">
              <div class="flex flex-wrap items-center gap-2">
                <h2 class="text-lg font-semibold">{{ plan.period_type === 'daily' ? tr("自动日报") : plan.period_type === 'weekly' ? tr("自动周报") : tr("自动月报") }}</h2>
                <span class="badge badge-sm" :class="plan.enabled ? 'badge-soft badge-success' : 'badge-ghost'">{{ tr(plan.enabled ? '已启用' : '未启用') }}</span>
              </div>
              <button type="button" class="btn btn-ghost btn-sm shrink-0" :disabled="saving === plan.period_type" @click="togglePlanEdit(plan.period_type)">
                <CircleX v-if="editingPlans[plan.period_type]" :size="15" aria-hidden="true" />
                <SquarePen v-else :size="15" aria-hidden="true" />
                {{ tr(editingPlans[plan.period_type] ? '取消编辑' : '编辑配置') }}
              </button>
            </div>

            <p class="text-xs text-base-content/60">{{ plan.period_type === 'daily' ? tr("每日发送上一日报告") : plan.period_type === 'weekly' ? tr("周一发送上一周报告") : tr("每月 1 日发送上一自然月报告") }}{{ tr("。启用后从下一周期开始，不补发启用前的历史。") }}</p>
            <p v-if="plan.enabled && !settings.notifications[plan.period_type]" class="text-sm text-warning">{{ tr("尚无启用渠道订阅此类报告，报告仍会生成；请在通知渠道中选择接收方式。") }}</p>

            <Transition name="edit-fade" mode="out-in">
              <div v-if="editingPlans[plan.period_type]" :key="`edit-${plan.period_type}`" class="space-y-4">
                <div class="grid gap-4 sm:grid-cols-2">
                  <fieldset class="fieldset min-w-0">
                    <legend class="fieldset-legend">{{ tr("启用") }}</legend>
                    <label class="flex min-h-10 cursor-pointer items-center gap-2 text-sm">
                      <input v-model="plan.enabled" type="checkbox" class="toggle toggle-neutral toggle-sm" />
                      <span>{{ tr(plan.enabled ? '已启用' : '未启用') }}</span>
                    </label>
                  </fieldset>
                  <fieldset class="fieldset min-w-0">
                    <legend class="fieldset-legend">{{ tr("发送时间") }}</legend>
                    <div class="flex items-center gap-2">
                      <input v-model="plan.send_hour" type="number" min="0" max="23" required class="input input-bordered input-sm w-20 font-mono" :aria-label="tr(&quot;发送小时&quot;)" />
                      <span>:</span>
                      <input v-model="plan.send_minute" type="number" min="0" max="59" required class="input input-bordered input-sm w-20 font-mono" :aria-label="tr(&quot;发送分钟&quot;)" />
                    </div>
                  </fieldset>
                </div>

                <fieldset class="fieldset min-w-0">
                  <legend class="fieldset-legend">{{ tr("飞书与 Telegram 通知渠道") }}</legend>
                  <p class="text-xs opacity-60">{{ tr("勾选后订阅该周期的报告生成事件；修改也会同步到通知渠道。") }}</p>
                  <label v-for="channel in plan.bot_channels" :key="channel.id" class="mt-2 flex cursor-pointer items-center gap-2 text-sm">
                    <input v-model="channel.selected" type="checkbox" class="checkbox checkbox-sm" />
                    <span>{{ channel.provider === 'feishu' ? tr("飞书") : 'Telegram' }} · {{ channel.name }}</span>
                  </label>
                  <p v-if="!plan.bot_channels.length" class="mt-2 text-sm opacity-60">{{ tr("没有可用的飞书或 Telegram 渠道。请启用渠道并将最低级别设为警告。") }}</p>
                  <router-link class="link mt-2 inline-block text-xs" to="/setting/notifications">{{ tr("管理通知渠道") }}</router-link>
                </fieldset>

                <fieldset class="fieldset min-w-0">
                  <legend class="fieldset-legend">{{ tr("邮件默认收件用户（选填）") }}</legend>
                  <p class="text-xs opacity-60">{{ tr("可选择有邮箱的启用用户或用户组，仅影响未指定收件人的邮件渠道，未选择时使用所有有效管理员邮箱。飞书和 Telegram 使用各自配置的目标。") }}</p>
                  <GroupValueInput @pending="pendingGroups += $event" v-model="plan.recipient_ids" kind="user" :users="settings.recipients" email-only :disabled="!!saving" />
                </fieldset>
              </div>

              <div v-else :key="`view-${plan.period_type}`" class="space-y-4">
                <div class="grid gap-4 sm:grid-cols-2">
                  <fieldset class="fieldset min-w-0">
                    <legend class="fieldset-legend">{{ tr("启用") }}</legend>
                    <div class="flex min-h-10 w-full items-center rounded-field bg-base-200 px-3 py-2 text-sm">{{ tr(plan.enabled ? '已启用' : '未启用') }}</div>
                  </fieldset>
                  <fieldset class="fieldset min-w-0">
                    <legend class="fieldset-legend">{{ tr("发送时间") }}</legend>
                    <div class="flex min-h-10 w-full items-center rounded-field bg-base-200 px-3 py-2 font-mono text-sm tabular-nums">{{ formatClock(plan.send_hour, plan.send_minute) }}</div>
                  </fieldset>
                </div>

                <fieldset class="fieldset min-w-0">
                  <legend class="fieldset-legend">{{ tr("飞书与 Telegram 通知渠道") }}</legend>
                  <div class="flex min-h-10 min-w-0 w-full flex-wrap items-center gap-2 rounded-field bg-base-200 px-3 py-2 text-sm">
                    <template v-if="plan.bot_channels.some((c) => c.selected)">
                      <AutoTooltip
                        v-for="channel in plan.bot_channels.filter((c) => c.selected)"
                        :key="channel.id"
                        :content="`${channel.provider === 'feishu' ? tr('飞书') : 'Telegram'} · ${channel.name}`"
                      >
                        <span tabindex="0" class="badge badge-soft badge-success badge-sm max-w-full min-w-0 cursor-help">
                          <span class="block max-w-[14rem] truncate sm:max-w-[20rem]">{{ channel.provider === 'feishu' ? tr("飞书") : 'Telegram' }} · {{ channel.name }}</span>
                        </span>
                      </AutoTooltip>
                    </template>
                    <span v-else class="opacity-60">—</span>
                  </div>
                </fieldset>

                <fieldset class="fieldset min-w-0">
                  <legend class="fieldset-legend">{{ tr("邮件默认收件用户（选填）") }}</legend>
                  <div class="flex min-h-10 min-w-0 w-full flex-wrap items-center gap-2 rounded-field bg-base-200 px-3 py-2 text-sm">
                    <template v-if="plan.recipient_ids.length">
                      <AutoTooltip
                        v-for="id in plan.recipient_ids"
                        :key="id"
                        :content="recipientLabel(id)"
                      >
                        <span tabindex="0" class="badge badge-ghost badge-sm max-w-full min-w-0 cursor-help">
                          <span class="block max-w-[14rem] truncate sm:max-w-[20rem]">{{ recipientLabel(id) }}</span>
                        </span>
                      </AutoTooltip>
                    </template>
                    <span v-else class="opacity-60">—</span>
                  </div>
                </fieldset>
              </div>
            </Transition>

            <p class="text-xs opacity-60">{{ tr("已订阅站内通知的用户：") }}{{ plan.subscriber_count || 0 }}{{ tr(" 位") }}</p>
            <div class="flex flex-wrap items-center justify-between gap-2 border-t border-base-300 pt-4">
              <span class="text-xs opacity-60">{{ tr("下次：") }}{{ reportDate(plan.next_run_at, true, plan.timezone) }}</span>
              <Transition name="edit-bar">
                <button v-if="editingPlans[plan.period_type]" class="btn btn-sm btn-neutral" :disabled="pendingGroups > 0 || !!saving || (plan.enabled && !settings.analytics_ready)">
                  <span v-if="saving === plan.period_type" class="loading loading-spinner loading-xs" />
                  {{ saving === plan.period_type ? tr("保存中…") : tr("保存计划") }}
                </button>
              </Transition>
            </div>
          </form>
        </div>
      </div>

      <!-- 历史报告 -->
      <div class="card gap-4 border border-base-300 bg-base-100 p-5">
        <div class="flex flex-wrap items-center justify-between gap-3 border-b border-base-300 pb-4">
          <h2 class="shrink-0 text-lg font-semibold">{{ tr("历史报告") }}</h2>
          <select v-model="filter" class="select select-bordered select-sm w-auto max-w-full" :aria-label="tr(&quot;筛选报告类型&quot;)">
            <option value="">{{ tr("全部周期") }}</option>
            <option value="daily">{{ tr("日报") }}</option>
            <option value="weekly">{{ tr("周报") }}</option>
            <option value="monthly">{{ tr("月报") }}</option>
          </select>
        </div>
        <div v-if="loading" class="grid min-h-48 place-items-center"><span class="loading loading-spinner loading-lg" /></div>
        <EmptyState v-else-if="error" type="error" :title="tr(&quot;列表加载失败&quot;)" :message="error" />
        <EmptyState v-else-if="!reports.length" :title="tr(&quot;暂无报告&quot;)" :message="isAdmin ? tr(&quot;生成上一周或上一月的报告，或启用自动报告计划。&quot;) : tr(&quot;订阅报告后，这里会显示对应周期的已归档报告。&quot;)" />
        <div v-else class="overflow-x-auto">
          <table class="table">
            <thead>
              <tr>
                <th>{{ tr("周期") }}</th>
                <th>{{ tr("修订") }}</th>
                <th>{{ tr("状态") }}</th>
                <th>{{ tr("生成时间") }}</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="report in reports" :key="report.id">
                <td><span class="font-medium">{{ reportTypeLabel(report.period_type) }}</span><div class="mt-1 text-xs opacity-60">{{ reportPeriod(report) }}</div></td>
                <td>#{{ report.revision }}</td>
                <td><span class="badge" :class="reportStatuses[report.status]?.class">{{ reportStatuses[report.status]?.label || report.status }}</span></td>
                <td>{{ reportDate(report.generated_at, true) }}</td>
                <td><router-link class="btn btn-sm btn-ghost" :to="`/reports/${report.id}`">{{ tr("查看") }}</router-link></td>
              </tr>
            </tbody>
          </table>
        </div>
        <div class="flex items-center justify-end gap-3 border-t border-base-300 pt-4">
          <span class="text-xs opacity-60">{{ tr("共") }} {{ total }} {{ tr("份 ·") }} {{ page }} / {{ pages }} {{ tr("页") }}</span>
          <button class="btn btn-sm" :disabled="page <= 1 || loading" @click="page--">{{ tr("上一页") }}</button>
          <button class="btn btn-sm" :disabled="page >= pages || loading" @click="page++">{{ tr("下一页") }}</button>
        </div>
      </div>
    </template>
  </div>
</template>
