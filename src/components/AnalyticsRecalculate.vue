<script setup>
import { computed, inject, ref, useId } from 'vue'
import { tr } from '@/i18n/index.js'
import AppAlert from '@/components/AppAlert.vue'
import ConfirmDialog from '@/components/ConfirmDialog.vue'
import http from '@/utils/http'
import { addCalendarDays, calendarDate, calendarMidnight, formatDate, timeSettings, timezoneOffsetLabel } from '@/i18n/time.js'

const emit = defineEmits(['recalculated', 'submitted'])
const isAdmin = inject('isAdmin', false)
const id = useId()
const dialog = ref(null)
const expanded = ref(false)
const scope = ref('range')
const start = ref('')
const end = ref('')
const today = ref('')
const error = ref('')
const notice = ref(null)

const datesValid = computed(() => /^\d{4}-\d{2}-\d{2}$/.test(start.value)
  && /^\d{4}-\d{2}-\d{2}$/.test(end.value)
  && start.value <= end.value && end.value <= today.value)
const range = computed(() => {
  if (!datesValid.value || scope.value === 'all') return null
  try {
    const startAt = calendarMidnight(start.value)
    const endAt = calendarMidnight(addCalendarDays(end.value, 1))
    if (startAt >= endAt) return null
    const startOffset = timezoneOffsetLabel(startAt)
    const endOffset = timezoneOffsetLabel(Date.parse(endAt) - 1)
    const offset = startOffset === endOffset ? startOffset : `${startOffset} → ${endOffset}`
    return tr('{0} 至 {1}（{2}）', [formatDate(start.value), formatDate(end.value), offset])
  } catch {
    return null
  }
})
const scopeLabel = computed(() => scope.value === 'all' ? tr('全部数据') : (range.value || tr('请选择有效的日期范围。')))

function open() {
  today.value = calendarDate()
  end.value = today.value
  start.value = addCalendarDays(today.value, -29)
  scope.value = 'range'
  expanded.value = false
  error.value = ''
  dialog.value?.ask({ title: tr('重新统计'), confirmText: tr('确认重算') })
}

async function submit() {
  error.value = ''
  const body = scope.value === 'all' ? { scope: 'all' } : {
    scope: 'range', start_date: start.value, end_date: end.value, timezone: timeSettings.timezone,
  }
  try {
    const { data } = await http.post('/api/analysis/recalculate', body)
    if (data?.success !== true) throw new Error()
    const queued = data.data?.snapshot_queued === true
    notice.value = {
      description: queued
        ? tr('快照重算已进入后台队列，完成后刷新页面即可查看新结果。')
        : tr('所选范围的统计将在下次查询时重新计算。'),
      queued,
    }
    emit('submitted', queued)
    if (!queued) emit('recalculated')
    return true
  } catch (cause) {
    error.value = cause.response?.data?.message || tr('无法提交统计重算，请稍后重试。')
    return false
  }
}
</script>

<template>
  <template v-if="isAdmin">
    <button type="button" class="btn btn-sm btn-outline" @click="open">{{ tr('重新统计') }}</button>
    <ConfirmDialog ref="dialog" :submit="submit" :confirm-disabled="scope === 'range' && !range">
      <template #message="{ pending }">
        <div class="mt-3 space-y-3 text-sm">
          <p>{{ tr('重算范围') }} <strong class="break-words font-bold">{{ scopeLabel }}</strong></p>
          <p class="text-base-content/70">{{ tr('重算会更新两页的图表和汇总结果，日期范围包含起止两天。扫描观测按 Elasticsearch 当前可见的数据统计。启用快照时，后台按执行重建快照，查无观测的执行会清除旧统计，跨日执行可能更新相邻日期。全部重算可能耗时较长并增加服务器负载。') }}</p>
          <div class="flex justify-end">
            <button type="button" class="btn btn-link btn-sm px-0" :aria-expanded="expanded"
              :aria-controls="`${id}-dates`" :disabled="pending" @click="expanded = !expanded">
              {{ expanded ? tr('收起时间选择') : tr('调整重算时间') }}
            </button>
          </div>
          <div v-show="expanded" :id="`${id}-dates`" class="space-y-2">
            <fieldset class="fieldset min-w-0">
              <legend class="fieldset-legend"><label :for="`${id}-scope`">{{ tr('重算范围') }}</label></legend>
              <select :id="`${id}-scope`" v-model="scope" class="select select-bordered w-full" :disabled="pending">
                <option value="range">{{ tr('日期范围') }}</option>
                <option value="all">{{ tr('全部数据') }}</option>
              </select>
            </fieldset>
            <div v-if="scope === 'range'" class="grid gap-3 sm:grid-cols-2">
              <fieldset class="fieldset min-w-0">
                <legend class="fieldset-legend"><label :for="`${id}-start`">{{ tr('开始日期') }}</label></legend>
                <input :id="`${id}-start`" v-model="start" type="date" min="0001-01-01" :max="end || today" class="input input-bordered w-full" :disabled="pending" />
              </fieldset>
              <fieldset class="fieldset min-w-0">
                <legend class="fieldset-legend"><label :for="`${id}-end`">{{ tr('结束日期（含当天）') }}</label></legend>
                <input :id="`${id}-end`" v-model="end" type="date" :min="start || '0001-01-01'" :max="today" class="input input-bordered w-full" :disabled="pending" />
              </fieldset>
            </div>
          </div>
          <p v-if="error" role="alert" class="text-error">{{ tr(error) }}</p>
        </div>
      </template>
    </ConfirmDialog>
    <AppAlert v-if="notice" type="success" :title="notice.queued ? tr('已提交重算') : tr('已请求重新统计')"
      :description="notice.description" @close="notice = null" />
  </template>
</template>
