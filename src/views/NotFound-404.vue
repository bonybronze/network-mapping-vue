<script setup>
import { computed, inject } from 'vue'
import ErrorPage from '@/components/ErrorPage.vue'
import { defaultPage } from '../utils/pageAccess.js'

const access = inject('access', null)
const homePath = computed(() => access?.value ? defaultPage(access.value) : '/')
</script>

<template>
  <ErrorPage :status-code="404" :home-path="homePath" />
</template>
