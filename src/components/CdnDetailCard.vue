<script setup>
import { computed } from 'vue'
import HelpTooltip from './HelpTooltip.vue'
import { tr } from '../i18n/index.js'
import {
  cdnKindLabel,
  cdnSignalLabel,
  cdnStatusBadgeClass,
  cdnStatusLabel,
  cdnStrengthLabel,
} from '../utils/cdn.js'

const props = defineProps({
  cdn: { type: Object, default: null },
  title: { type: String, default: '' },
})

const evidenceList = computed(() => Array.isArray(props.cdn?.evidence) ? props.cdn.evidence : [])
</script>

<template>
  <section v-if="cdn" class="rounded-xl border border-base-300 bg-base-100 p-5 shadow-sm">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <h2 class="font-semibold">{{ title || tr('CDN / 边缘识别') }}</h2>
      <div class="flex flex-wrap items-center gap-1.5">
        <span class="badge badge-sm badge-soft" :class="cdnStatusBadgeClass(cdn.status)">
          {{ cdnStatusLabel(cdn.status) }}
        </span>
        <span v-if="cdn.provider" class="badge badge-sm badge-outline font-mono">{{ cdn.provider }}</span>
        <span v-if="cdn.kind" class="badge badge-sm badge-ghost">{{ cdnKindLabel(cdn.kind) }}</span>
        <span v-if="typeof cdn.score === 'number'" class="badge badge-sm badge-ghost tabular-nums">
          {{ tr('评分') }} {{ cdn.score }}
        </span>
      </div>
    </div>

    <div v-if="cdn.status === 'expired' || cdn.layered || cdn.conflict" class="mt-3 flex flex-wrap gap-2">
      <div v-if="cdn.status === 'expired'" class="alert alert-soft py-2 text-xs">
        <span>{{ tr('该资产曾被识别为 CDN / 边缘节点，但在最近一次规则重算或扫描中未再命中当前规则，历史识别结果与证据已保留为过期状态。') }}</span>
      </div>
      <div v-if="cdn.layered" class="alert alert-info alert-soft py-2 text-xs">
        <span>{{ tr('检测到多层 CDN / 边缘透传链路（主厂商取 IP 归属段）。') }}</span>
      </div>
      <div v-if="cdn.conflict" class="alert alert-warning alert-soft py-2 text-xs">
        <span>{{ tr('仅命中响应头特征，IP 与 ASN 均未覆盖；置信度已封顶为「很可能」。') }}</span>
      </div>
    </div>

    <dl class="mt-4 grid grid-cols-2 gap-x-4 gap-y-2 text-xs sm:grid-cols-4">
      <div><dt class="opacity-60"><HelpTooltip :content="tr('状态为已确认或很可能，且厂商类型为 CDN、云 WAF 或边缘代理时判定为是。')">{{ tr('是否边缘节点') }}</HelpTooltip></dt><dd class="font-medium">{{ cdn.is_cdn ? tr('是') : tr('否') }}</dd></div>
      <div><dt class="opacity-60">{{ tr('候选厂商') }}</dt><dd class="font-mono">{{ (cdn.providers || []).join(', ') || '-' }}</dd></div>
      <div><dt class="opacity-60"><HelpTooltip :content="tr('判定时使用的官方与自定义 IP 段快照版本号。')">{{ tr('段版本') }}</HelpTooltip></dt><dd class="tabular-nums">{{ cdn.range_revision ?? '-' }}</dd></div>
      <div><dt class="opacity-60"><HelpTooltip :content="tr('左侧为 CDN 规则版本号，右侧 W 为 Web 检测规则集版本号。')">{{ tr('规则版本') }}</HelpTooltip></dt><dd class="tabular-nums">{{ cdn.rule_revision ?? '-' }} / W{{ cdn.web_ruleset_revision ?? '-' }}</dd></div>
    </dl>

    <div v-if="evidenceList.length" class="mt-4 overflow-x-auto">
      <table class="table table-xs">
        <thead>
          <tr>
            <th>{{ tr('信号') }}</th>
            <th>{{ tr('强度') }}</th>
            <th>{{ tr('厂商') }}</th>
            <th>{{ tr('规则 ID') }}</th>
            <th>{{ tr('字段') }}</th>
            <th>{{ tr('摘要') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(ev, idx) in evidenceList" :key="`${ev.rule_id}-${idx}`">
            <td>{{ cdnSignalLabel(ev.signal) }}</td>
            <td>{{ cdnStrengthLabel(ev.strength) }}</td>
            <td class="font-mono">{{ ev.provider }}</td>
            <td class="font-mono opacity-80">{{ ev.rule_id }}</td>
            <td class="font-mono opacity-80">{{ ev.field_path }}</td>
            <td class="max-w-xs truncate font-mono" :title="ev.excerpt">{{ ev.excerpt }}</td>
          </tr>
        </tbody>
      </table>
    </div>
    <p v-else class="mt-3 text-xs opacity-60">{{ tr('暂无命中的 CDN 或边缘代理证据。') }}</p>
  </section>
</template>
