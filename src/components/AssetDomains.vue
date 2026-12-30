<script setup>
import { computed, ref } from 'vue'
import { Check, Copy } from '@lucide/vue'
import { tr } from '../i18n/index.js'

const props = defineProps({
  domains: { type: Array, default: () => [] },
  compact: { type: Boolean, default: false },
  listClass: { type: String, default: '' },
})

const expanded = ref(false)
const visible = computed(() => props.compact && !expanded.value ? props.domains.slice(0, 3) : props.domains)

const copiedDomain = ref('')
let copiedTimer = null
async function copyDomain(domain) {
  if (!domain) return
  try {
    await navigator.clipboard?.writeText(domain)
    copiedDomain.value = domain
    clearTimeout(copiedTimer)
    copiedTimer = setTimeout(() => { copiedDomain.value = '' }, 1500)
  } catch {
    // Ignore clipboard permission failures.
  }
}

import { assetUrlForDomain } from '../utils/assetTarget.js'

function domainDetailUrl(domain) {
  return assetUrlForDomain(domain)
}
</script>

<template>
  <div v-if="domains.length">
    <ul :class="compact ? 'space-y-1' : (listClass || 'grid gap-x-6 gap-y-2 sm:grid-cols-2 xl:grid-cols-3')">
      <li v-for="domain in visible" :key="domain" class="group/domain flex min-w-0 items-center gap-0.5">
        <a :href="domainDetailUrl(domain)" class="link min-w-0 break-all font-mono" :class="compact ? 'text-xs' : 'text-sm'" target="_blank" rel="noopener noreferrer">{{ domain }}</a>
        <button
          type="button"
          class="m-0 inline-flex shrink-0 cursor-pointer items-center justify-center rounded p-0.5 opacity-0 transition-opacity hover:bg-base-300/60 group-hover/domain:opacity-75 focus-visible:opacity-100 hover:!opacity-100"
          :aria-label="tr('复制域名')"
          :title="copiedDomain === domain ? tr('已复制') : tr('复制域名')"
          @click.stop="copyDomain(domain)"
        >
          <Check v-if="copiedDomain === domain" class="size-3 text-success" aria-hidden="true" />
          <Copy v-else class="size-3" aria-hidden="true" />
        </button>
      </li>
    </ul>
    <button v-if="compact && domains.length > 3" type="button" class="link mt-1 text-xs" :aria-expanded="expanded" @click="expanded = !expanded">
      {{ expanded ? tr('收起') : tr('另有 {0} 个', [domains.length - 3]) }}
    </button>
  </div>
  <span v-else-if="compact">-</span>
  <p v-else class="text-sm opacity-60">{{ tr('暂无域名') }}</p>
</template>
