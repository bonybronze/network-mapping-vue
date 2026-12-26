<script setup>
import { computed, inject } from 'vue'
import { useRoute } from 'vue-router'
import ErrorPage from '@/components/ErrorPage.vue'
import { defaultPage } from '../utils/pageAccess.js'

const route = useRoute()
const access = inject('access', null)

const statusCode = computed(() => route.meta?.errorStatus ?? route.params?.code ?? 404)
const homePath = computed(() => access?.value ? defaultPage(access.value) : '/')
</script>

<template>
  <ErrorPage :status-code="statusCode" :home-path="homePath" />
</template>
