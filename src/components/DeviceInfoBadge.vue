<script setup>
import { computed, ref } from 'vue'
import { tr } from '@/i18n'
import AutoTooltip from '@/components/AutoTooltip.vue'
import {
  browserIconUrl,
  deviceTypeLabel,
  fallbackBrowserIconUrl,
  fallbackOsIconUrl,
  formatBrowserLabel,
  formatOsLabel,
  osIconUrl,
} from '@/utils/clientDevice.js'

const props = defineProps({
  device: { type: Object, default: null },
  userAgent: { type: String, default: '' },
})

const failedOsSrc = ref('')
const failedBrowserSrc = ref('')

const rawOsSrc = computed(() => osIconUrl(props.device))
const rawBrowserSrc = computed(() => browserIconUrl(props.device))
const osSrc = computed(() => (failedOsSrc.value === rawOsSrc.value ? fallbackOsIconUrl() : rawOsSrc.value))
const browserSrc = computed(() => (failedBrowserSrc.value === rawBrowserSrc.value ? fallbackBrowserIconUrl() : rawBrowserSrc.value))

const osLabel = computed(() => formatOsLabel(props.device))
const browserLabel = computed(() => formatBrowserLabel(props.device))
const model = computed(() => props.device?.deviceModel || '')
const typeLabel = computed(() => deviceTypeLabel(props.device?.deviceType) || tr('未知'))
const hasStructured = computed(() => !!(osLabel.value || browserLabel.value))
const hasTooltip = computed(() => hasStructured.value || !!props.userAgent)
</script>

<template>
  <AutoTooltip
    v-if="hasTooltip"
    :copy-text="userAgent || device?.summary || ''"
    :copyable="!!userAgent"
  >
    <div v-if="hasStructured" class="flex min-w-0 cursor-default items-center gap-2 text-xs">
      <div class="flex shrink-0 items-center gap-1" aria-hidden="true">
        <img
          :src="osSrc"
          alt=""
          width="16"
          height="16"
          class="size-4 shrink-0 object-contain"
          decoding="async"
          @error="failedOsSrc = rawOsSrc"
        />
        <img
          :src="browserSrc"
          alt=""
          width="16"
          height="16"
          class="size-4 shrink-0 object-contain"
          decoding="async"
          @error="failedBrowserSrc = rawBrowserSrc"
        />
      </div>

      <div class="min-w-0 flex-1">
        <div class="flex flex-wrap items-center gap-1 leading-tight">
          <span v-if="browserLabel" class="truncate font-medium">{{ browserLabel }}</span>
          <span v-if="browserLabel && osLabel" class="opacity-40">·</span>
          <span v-if="osLabel" class="truncate opacity-80">{{ osLabel }}</span>
          <span v-if="model" class="badge badge-ghost badge-xs">{{ model }}</span>
          <span v-else-if="device?.deviceType && device.deviceType !== 'desktop' && device.deviceType !== 'unknown'" class="badge badge-ghost badge-xs">{{ typeLabel }}</span>
        </div>
      </div>
    </div>
    <span v-else class="block max-w-72 truncate text-xs opacity-70">{{ userAgent }}</span>

    <template #content>
      <div class="space-y-1.5 text-xs">
        <div class="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <span class="opacity-60">{{ tr('设备类型') }}:</span>
          <span class="font-medium">{{ typeLabel }}<template v-if="model"> ({{ model }})</template></span>
        </div>
        <div v-if="osLabel || browserLabel" class="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <span class="opacity-60">{{ tr('登录设备') }}:</span>
          <span>{{ [browserLabel, osLabel].filter(Boolean).join(' · ') }}</span>
        </div>
        <div v-if="userAgent" class="border-t border-base-300 pt-1.5">
          <div class="mb-0.5 opacity-60">{{ tr('请求头') }} (User-Agent)</div>
          <div class="break-all font-mono text-[11px] leading-relaxed opacity-85">{{ userAgent }}</div>
        </div>
      </div>
    </template>
  </AutoTooltip>
  <span v-else class="text-xs opacity-60">--</span>
</template>
