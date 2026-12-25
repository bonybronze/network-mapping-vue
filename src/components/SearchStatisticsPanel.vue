<script setup>
import { computed } from 'vue'
import EmptyState from '@/components/EmptyState.vue'
import CountryFlag from '@/components/CountryFlag.vue'
import SearchResultSummary from '@/components/SearchResultSummary.vue'
import StatisticsChart from '@/components/StatisticsChart.vue'
import { locale, tr } from '@/i18n/index.js'

const props = defineProps({
  query: { type: String, required: true },
  group: { type: String, required: true },
  result: { type: Object, default: null },
  loading: Boolean,
  canReadWeb: { type: Boolean, default: true },
  canReadService: { type: Boolean, default: true },
})
const emit = defineEmits(['update:group'])
const groups = computed(() => {
  const entries = {}
  if (props.canReadService) entries.service = tr('识别服务')
  entries.port = tr('端口')
  entries.protocol = tr('传输协议')
  entries.country = tr('国家／地区')
  entries.asn = 'ASN/ISP'
  if (props.canReadWeb) entries.tech = tr('技术栈')
  entries.cdn_provider = tr('CDN 厂商')
  return entries
})
const data = computed(() => props.result?.data)
function bucketLabel({ key, isp }) {
  if (props.group === 'country') return key.toUpperCase()
  if (props.group !== 'asn') return key
  const number = /^(?:as)?(\d+)$/i.exec(key)?.[1]
  const label = number ? `AS${number}` : key
  return isp ? `${label} · ${isp}` : label
}
const rows = computed(() => {
  if (!data.value) return []
  const buckets = data.value.buckets.map(bucket => ({
    key: bucket.key,
    label: bucketLabel(bucket),
    count: bucket.count,
  }))
  if (data.value.missing_count > 0) {
    buckets.push({ key: null, label: tr('未知'), count: data.value.missing_count })
  }
  return buckets
})
const chartMeta = computed(() => ({ group_by: props.group }))
const countFormat = computed(() => new Intl.NumberFormat(locale.value))
const shareFormat = computed(() => new Intl.NumberFormat(locale.value, {
  style: 'percent',
  maximumFractionDigits: 1,
}))
</script>

<template>
  <section class="mt-10 rounded-xl border border-base-300 bg-base-100 p-4 shadow-sm" :aria-busy="loading">
    <div class="mb-4 flex flex-wrap items-center justify-between gap-2">
      <h2 class="text-lg font-semibold">{{ tr('搜索统计') }}</h2>
      <div class="flex min-w-0 flex-wrap items-center gap-3">
        <SearchResultSummary :query="query" :total="data?.total" :result="result" />
        <label class="inline-flex max-w-full items-center gap-2 text-sm">
          <span class="shrink-0 whitespace-nowrap">{{ tr('统计分组') }}</span>
          <select class="select select-bordered select-sm w-auto min-w-0" :value="group" @change="emit('update:group', $event.target.value)">
            <option v-for="(label, value) in groups" :key="value" :value="value">{{ label }}</option>
          </select>
        </label>
      </div>
    </div>

    <div v-if="loading" class="skeleton h-64 w-full rounded-box" role="status">
      <span class="sr-only">{{ tr('统计中') }}</span>
    </div>
    <template v-else-if="data">
      <EmptyState v-if="data.total === 0" :title="tr('没有匹配的资产。')" />
      <template v-else>
        <p class="mb-3 text-xs opacity-70">
          {{ tr('按端点数显示前 10 个已知分组，占比以全部命中端点为分母。') }}
          <template v-if="group === 'tech'">{{ tr('同一端点可计入多个技术栈，占比之和可能超过 100%。') }}</template>
        </p>
        <p v-if="data.count_error_upper_bound > 0" class="alert alert-warning alert-soft mb-3 text-xs">
          {{ tr('已知分组的排名和计数可能近似，端点总数为精确值。') }}
        </p>
        <div class="grid gap-4 lg:grid-cols-2">
          <StatisticsChart
            :rows="rows"
            :meta="chartMeta"
            metric="count"
            type="bar"
            :title="groups[group]"
            :category-title="groups[group]"
            :value-title="tr('端点数')"
            :toolbar-export-name="`search-statistics-${group}`"
          />
          <div class="overflow-x-auto">
            <table class="table table-sm">
              <thead>
                <tr>
                  <th scope="col">{{ groups[group] }}</th>
                  <th scope="col" class="text-right">{{ tr('端点数') }}</th>
                  <th scope="col" class="text-right">{{ tr('占比') }}</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="row in rows" :key="row.key === null ? 'missing' : 'bucket:' + row.key">
                  <th scope="row" class="break-all font-normal">
                    <span class="inline-flex items-center gap-1.5">
                      <CountryFlag v-if="group === 'country' && row.key" :code="row.key" />
                      <span>{{ row.label }}</span>
                    </span>
                  </th>
                  <td class="text-right tabular-nums">{{ countFormat.format(row.count) }}</td>
                  <td class="text-right tabular-nums">{{ shareFormat.format(row.count / data.total) }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </template>
    </template>
  </section>
</template>
