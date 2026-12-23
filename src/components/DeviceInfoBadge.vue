<script setup>
import { computed } from 'vue'
import {
  browserIconKey,
  deviceTypeLabel,
  formatBrowserLabel,
  formatDeviceTooltip,
  formatOsLabel,
  osIconKey,
} from '@/utils/clientDevice.js'

const props = defineProps({
  device: { type: Object, default: null },
  userAgent: { type: String, default: '' },
})

const osIcon = computed(() => osIconKey(props.device))
const browserIcon = computed(() => browserIconKey(props.device))
const osLabel = computed(() => formatOsLabel(props.device))
const browserLabel = computed(() => formatBrowserLabel(props.device))
const model = computed(() => props.device?.deviceModel || '')
const typeLabel = computed(() => deviceTypeLabel(props.device?.deviceType))
const hasStructured = computed(() => !!(osLabel.value || browserLabel.value))
const tooltip = computed(() => formatDeviceTooltip(props.device, props.userAgent))
</script>

<template>
  <div v-if="hasStructured" class="flex min-w-0 items-center gap-2 text-xs" :title="tooltip">
    <div class="flex shrink-0 items-center gap-1" aria-hidden="true">
      <!-- OS SVG Icon -->
      <svg v-if="osIcon === 'windows'" class="size-4 text-sky-500" viewBox="0 0 24 24" fill="currentColor">
        <path d="M3 5.55 10.35 4.5v7.1H3V5.55zm0 12.9 7.35 1.05v-7.05H3v6zm8.25 1.18L21 21v-8.55h-9.75v7.18zm0-15.26v7.23H21V3l-9.75 1.37z" />
      </svg>
      <svg v-else-if="osIcon === 'apple'" class="size-4 opacity-80" viewBox="0 0 24 24" fill="currentColor">
        <path d="M16.36 12.7c-.02-2.1 1.72-3.12 1.8-3.17-.98-1.44-2.51-1.63-3.05-1.65-1.29-.13-2.54.76-3.2.76-.66 0-1.68-.74-2.77-.72-1.42.02-2.74.83-3.47 2.11-1.49 2.58-.38 6.4 1.06 8.49.71 1.02 1.55 2.17 2.66 2.13 1.07-.04 1.48-.69 2.77-.69 1.29 0 1.66.69 2.78.67 1.15-.02 1.88-1.04 2.58-2.07.82-1.19 1.15-2.34 1.17-2.4-.03-.01-2.31-.89-2.33-3.46zM14.27 6.5c.59-.71.98-1.7.87-2.69-.85.03-1.88.57-2.49 1.28-.54.63-1.02 1.64-.89 2.61.95.07 1.92-.48 2.51-1.2z" />
      </svg>
      <svg v-else-if="osIcon === 'android'" class="size-4 text-emerald-500" viewBox="0 0 24 24" fill="currentColor">
        <path d="M17.6 9.48 19.44 6.3a.45.45 0 0 0-.16-.61.45.45 0 0 0-.61.16l-1.87 3.24a11.3 11.3 0 0 0-9.6 0L5.33 5.85a.45.45 0 0 0-.61-.16.45.45 0 0 0-.16.61L6.4 9.48A10.1 10.1 0 0 0 2 17.5h20a10.1 10.1 0 0 0-4.4-8.02zM8.5 14.5a1 1 0 1 1 0-2 1 1 0 0 1 0 2zm7 0a1 1 0 1 1 0-2 1 1 0 0 1 0 2z" />
      </svg>
      <svg v-else-if="osIcon === 'linux'" class="size-4 text-amber-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
        <path d="M12 3c-2.5 0-4 2-4 5.2 0 1.7-.7 3.1-1.6 4.4-.9 1.3-1.4 2.5-1.4 3.9 0 2 1.4 3.5 3.5 3.5h7c2.1 0 3.5-1.5 3.5-3.5 0-1.4-.5-2.6-1.4-3.9-.9-1.3-1.6-2.7-1.6-4.4C16 5 14.5 3 12 3z" />
        <circle cx="10.2" cy="8.2" r=".7" fill="currentColor" stroke="none" />
        <circle cx="13.8" cy="8.2" r=".7" fill="currentColor" stroke="none" />
        <path d="M10.5 10.5c1 .6 2 .6 3 0" />
      </svg>
      <svg v-else-if="osIcon === 'harmonyos'" class="size-4 text-blue-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
        <circle cx="12" cy="11" r="6" />
        <path d="M7.5 19.5h9" />
      </svg>
      <svg v-else-if="osIcon === 'chromeos'" class="size-4 text-sky-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
        <circle cx="12" cy="12" r="9" />
        <circle cx="12" cy="12" r="3.5" />
        <path d="M12 8.5h7.8M8.9 13.7 5 7M15 13.8l-3.9 6.7" />
      </svg>
      <svg v-else class="size-4 opacity-60" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
        <rect x="3" y="4" width="18" height="12" rx="2" />
        <path d="M8 20h8M12 16v4" />
      </svg>

      <!-- Browser / Client SVG Icon -->
      <svg v-if="browserIcon === 'chrome'" class="size-4 text-blue-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
        <circle cx="12" cy="12" r="9" />
        <circle cx="12" cy="12" r="3.4" fill="currentColor" stroke="none" />
        <path d="M12 8.6h8.2M8.9 13.6 4.8 6.8M15 13.8l-4 6.9" />
      </svg>
      <svg v-else-if="browserIcon === 'edge'" class="size-4 text-cyan-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
        <path d="M20.5 13.5A8.5 8.5 0 1 0 12 20.5c3 0 5.5-1.2 7-3" />
        <path d="M4.5 12h15.5c0-3.5-2.8-6-6.5-6-3.3 0-6 2.5-6 5.8 0 3.2 2.4 5.2 5.6 5.2" />
      </svg>
      <svg v-else-if="browserIcon === 'firefox'" class="size-4 text-orange-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
        <circle cx="12" cy="12" r="9" />
        <path d="M16.5 8.5c-1.5-2-4.7-2.2-6.5-.5-2 1.8-2 5.2 0 7 2 1.8 5.2 1.5 6.8-.7.9-1.2 1.2-2.7.9-4.1" />
        <path d="M9.5 12c.3-1.4 1.6-2.3 3-2 1.3.3 2.1 1.5 1.8 2.8" />
      </svg>
      <svg v-else-if="browserIcon === 'safari'" class="size-4 text-sky-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
        <circle cx="12" cy="12" r="9" />
        <polygon points="15.8,8.2 13.5,13.5 8.2,15.8 10.5,10.5" fill="currentColor" stroke="none" />
      </svg>
      <svg v-else-if="browserIcon === 'opera'" class="size-4 text-rose-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2">
        <circle cx="12" cy="12" r="8.5" />
        <ellipse cx="12" cy="12" rx="3.4" ry="5.6" />
      </svg>
      <svg v-else-if="browserIcon === 'brave'" class="size-4 text-orange-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round">
        <path d="M12 3 5 6v6c0 4.5 3 7.8 7 9 4-1.2 7-4.5 7-9V6l-7-3z" />
        <path d="M9 10.5 12 13l3-2.5M10 15.5l2 1.5 2-1.5" />
      </svg>
      <svg v-else-if="browserIcon === 'wechat'" class="size-4 text-emerald-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
        <path d="M9.5 4.5c-3.6 0-6.5 2.4-6.5 5.4 0 1.7 1 3.2 2.5 4.2l-.7 2.2 2.4-1.1c.7.2 1.5.3 2.3.3" />
        <path d="M15 9.5c3.3 0 6 2.1 6 4.8 0 1.5-.9 2.9-2.2 3.8l.6 2-2.2-1c-.7.2-1.4.3-2.2.3-3.3 0-6-2.1-6-4.8 0-2.7 2.7-5.1 6-5.1z" />
      </svg>
      <svg v-else-if="browserIcon === 'terminal'" class="size-4 opacity-75" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
        <rect x="3" y="4" width="18" height="16" rx="2" />
        <path d="m7 9 3 3-3 3M13 15h4" />
      </svg>
      <svg v-else-if="browserIcon === 'bot'" class="size-4 opacity-75" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
        <rect x="4" y="8" width="16" height="11" rx="2" />
        <path d="M12 4v4M9 13h.01M15 13h.01M9 16h6" />
      </svg>
      <svg v-else class="size-4 opacity-60" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
        <circle cx="12" cy="12" r="9" />
        <path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" />
      </svg>
    </div>

    <div class="min-w-0 flex-1">
      <div class="flex flex-wrap items-center gap-1 leading-tight">
        <span v-if="browserLabel" class="truncate font-medium">{{ browserLabel }}</span>
        <span v-if="browserLabel && osLabel" class="opacity-40">·</span>
        <span v-if="osLabel" class="truncate opacity-80">{{ osLabel }}</span>
        <span v-if="model" class="badge badge-ghost badge-xs">{{ model }}</span>
        <span v-else-if="typeLabel && device?.deviceType !== 'desktop'" class="badge badge-ghost badge-xs">{{ typeLabel }}</span>
      </div>
    </div>
  </div>
  <span v-else class="block max-w-72 truncate text-xs opacity-70" :title="userAgent || ''">{{ userAgent || '--' }}</span>
</template>
