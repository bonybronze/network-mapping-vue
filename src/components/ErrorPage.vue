<script setup>
import { computed, watchEffect } from 'vue'
import { tr } from '../i18n/index.js'
import LanguageSelect from './LanguageSelect.vue'
import ThemeToggle from './ThemeToggle.vue'
import { resolveErrorPage } from '../utils/errorPages.js'

const props = defineProps({
  statusCode: {
    type: [Number, String],
    default: 404,
  },
  title: {
    type: String,
    default: '',
  },
  description: {
    type: String,
    default: '',
  },
  requestId: {
    type: String,
    default: '',
  },
  homePath: {
    type: String,
    default: '/',
  },
  onRetry: {
    type: Function,
    default: null,
  },
})

const page = computed(() => resolveErrorPage(props.statusCode, {
  title: props.title || undefined,
  description: props.description || undefined,
}))

watchEffect(() => {
  if (typeof document !== 'undefined') {
    document.title = page.value.documentTitle
  }
})

function handleRetry() {
  if (typeof props.onRetry === 'function') {
    props.onRetry()
    return
  }
  window.location.reload()
}

function handleBack() {
  if (window.history.length > 1) {
    window.history.back()
    return
  }
  window.location.assign(props.homePath || '/')
}
</script>

<template>
  <div class="flex min-h-screen flex-col bg-base-200 font-sans text-base-content">
    <header class="flex items-center justify-between gap-4 px-4 pt-4 sm:px-8">
      <a
        :href="homePath || '/'"
        class="inline-flex items-center gap-2 text-sm font-bold tracking-wide text-base-content/80 transition-colors hover:text-base-content"
      >
        <span>Cyberspace Mapping</span>
        <span class="badge badge-warning badge-sm">{{ tr("实验性") }}</span>
      </a>

      <div class="flex items-center gap-2">
        <LanguageSelect />
        <ThemeToggle />
      </div>
    </header>

    <main class="flex grow flex-col items-center justify-center px-6 py-12 text-center">
      <h1 class="error-status-code select-none text-7xl font-black leading-none tracking-tight tabular-nums sm:text-8xl md:text-9xl">
        {{ page.statusCode }}
      </h1>
      <h2 class="mt-4 text-xl font-bold text-base-content sm:text-2xl">
        {{ page.title }}
      </h2>
      <p class="mt-2.5 max-w-md text-sm leading-relaxed text-base-content/70 sm:text-base" role="alert">
        {{ page.description }}
      </p>
      <div
        v-if="requestId"
        class="mt-5 inline-flex flex-wrap items-center justify-center gap-1.5 rounded-full border border-base-300 bg-base-100 px-3 py-1 text-xs text-base-content/65"
      >
        <span>{{ tr("请求 ID：") }}</span>
        <code class="font-mono text-base-content break-all">{{ requestId }}</code>
      </div>

      <div class="mt-8 flex flex-wrap items-center justify-center gap-3">
        <template v-if="page.retryPrimary">
          <button type="button" class="btn btn-neutral" @click="handleRetry">
            {{ tr("重新加载") }}
          </button>
          <a :href="homePath || '/'" class="btn btn-outline">
            {{ tr("返回首页") }}
          </a>
        </template>
        <template v-else>
          <a :href="homePath || '/'" class="btn btn-neutral">
            {{ tr("返回首页") }}
          </a>
          <button type="button" class="btn btn-outline" @click="handleBack">
            {{ tr("返回上一页") }}
          </button>
        </template>
      </div>
    </main>

    <footer class="footer footer-center bg-neutral p-4 text-neutral-content sm:footer-horizontal">
      <aside>
        <p>Copyright © 2026 - All right reserved by Abdc.world</p>
      </aside>
    </footer>
  </div>
</template>
