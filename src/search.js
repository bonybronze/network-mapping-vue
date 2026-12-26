import StartupFailure from './components/StartupFailure.vue'
import { i18n, locale, tr } from './i18n/index.js'
import { watch } from 'vue'
import LanguageSelect from './components/LanguageSelect.vue'
import { createApp } from 'vue'
import Search from './Search.vue'
import './style.css'
import { loadBrowserSession } from './utils/http'
import { loginUrl } from './utils/loginRedirect.js'
import { loadSystemPreferences, syncSystemPreferences } from './utils/systemPreferences'
import { initWebAnalytics } from './utils/webAnalytics'

async function start() {
  const root = document.querySelector('#search')
  try {
    if (!await loadBrowserSession()) {
      window.location.replace(loginUrl())
      return
    }
    await loadSystemPreferences()
    createApp(Search).use(i18n).component('LanguageSelect', LanguageSelect).mount('#search')
    syncSystemPreferences()
    initWebAnalytics()
  } catch (error) {
    if (error.response?.status === 401) {
      window.location.replace(loginUrl())
      return
    }
    const fallback = createApp(StartupFailure, {
      statusCode: error.response?.status,
      retry: () => { fallback.unmount(); start() },
    }).use(i18n)
    fallback.mount(root)
  }
}
window.addEventListener('session-expired', () => window.location.replace(loginUrl()), { once: true })
start()

watch(locale, () => { document.title = tr('搜索') + ' · Cyberspace Mapping' }, { immediate: true })
