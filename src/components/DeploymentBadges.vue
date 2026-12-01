<script setup>
import { computed } from 'vue'
import { tr } from '../i18n/index.js'

const props = defineProps({ deployment: { type: Object, default: null } })

const kind = computed(() => ({ docker: 'Docker', native: tr('原生部署') })[props.deployment?.kind])
const source = computed(() => ({ file: 'TOML', env: tr('环境变量') })[props.deployment?.config_source])
const transport = computed(() => ({ https: 'HTTPS', local_http: tr('本机 HTTP'), reverse_proxy_https: tr('反代 HTTPS') })[props.deployment?.transport])
</script>

<template>
  <span v-if="kind" class="inline-flex flex-wrap items-center gap-1">
    <span class="badge badge-sm" :class="deployment.kind === 'docker' ? 'badge-info badge-soft' : 'badge-ghost'">{{ kind }}</span>
    <span v-if="source" class="badge badge-sm badge-ghost">{{ source }}</span>
    <span v-if="transport" class="badge badge-sm badge-ghost">{{ transport }}</span>
    <span v-if="deployment.listener" class="font-mono text-xs opacity-70">{{ deployment.listener }}</span>
  </span>
  <span v-else class="text-sm opacity-60">{{ tr('未上报') }}</span>
</template>
