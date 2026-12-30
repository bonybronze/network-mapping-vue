import StartupFailure from './components/StartupFailure.vue'
import { i18n, locale, tr } from './i18n/index.js'
import { watch } from 'vue'
import LanguageSelect from './components/LanguageSelect.vue'
import { createApp } from 'vue'
import AssetDetail from './views/AssetDetail.vue'
import DomainAssetDetail from './views/DomainAssetDetail.vue'
import './style.css'
import { loadBrowserSession } from './utils/http'
import { loginUrl } from './utils/loginRedirect.js'
import { loadSystemPreferences, syncSystemPreferences } from './utils/systemPreferences'
import { initWebAnalytics } from './utils/webAnalytics'
import { resolveAssetEntryMode } from './utils/assetTarget.js'

const entryMode = resolveAssetEntryMode(window.location.search)
const EntryComponent = entryMode === 'domain' ? DomainAssetDetail : AssetDetail

async function start() {
  const root = document.querySelector('#asset')
  try {
    if (!await loadBrowserSession()) {
      window.location.replace(loginUrl())
      return
    }
    await loadSystemPreferences()
    createApp(EntryComponent).use(i18n).component('LanguageSelect', LanguageSelect).mount('#asset')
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

watch(locale, () => {
  document.title = (entryMode === 'domain' ? tr('域名资产详情') : tr('资产详情')) + ' · Cyberspace Mapping'
}, { immediate: true })
