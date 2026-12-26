<script setup>
import { computed } from 'vue'
import { tr } from '../i18n/index.js'
import ErrorPage from './ErrorPage.vue'
import { resolveStartupErrorStatus } from '../utils/errorPages.js'

const props = defineProps({
  retry: { type: Function, required: true },
  statusCode: { type: [Number, String], default: null },
})

const resolvedStatus = computed(() => resolveStartupErrorStatus(props.statusCode))
</script>

<template>
  <ErrorPage
    :status-code="resolvedStatus"
    :description="tr('应用初始化失败，请检查网络或部署配置后重试。')"
    :on-retry="retry"
  />
</template>
