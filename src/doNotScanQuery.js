import { i18n, locale, tr } from './i18n/index.js'
import { watch } from 'vue'
import { createApp } from 'vue'
import LanguageSelect from './components/LanguageSelect.vue'
import DoNotScanQuery from './DoNotScanQuery.vue'
import './style.css'
import { initWebAnalytics } from './utils/webAnalytics'

const app = createApp(DoNotScanQuery).use(i18n).component('LanguageSelect', LanguageSelect)

app.mount('#do-not-scan-query')
initWebAnalytics()

watch(locale, () => { document.title = `${tr('不要扫描申请查询')} · Cyberspace Mapping` }, { immediate: true })
