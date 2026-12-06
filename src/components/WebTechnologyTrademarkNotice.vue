<script setup>
import { computed } from 'vue'
import { tr } from '../i18n/index.js'

const props = defineProps({ endpoints: { type: Array, required: true } })
const hasHaproxy = computed(() => props.endpoints.some(({ web }) =>
  ['identified', 'partial'].includes(web?.status) && Array.isArray(web.technologies) &&
  web.technologies.slice(0, 64).some(({ id }) => id === 'haproxy-stats')
))
</script>

<template>
  <footer v-if="hasHaproxy" class="mt-2 text-xs text-base-content/70">
    {{ tr("HAProxy® 是 HAProxy Technologies SAS 的注册商标。") }}
  </footer>
</template>
