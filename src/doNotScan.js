import { i18n, locale, tr } from './i18n/index.js'
import { watch } from 'vue'
import { createApp } from 'vue'
import LanguageSelect from './components/LanguageSelect.vue'
import DoNotScan from './DoNotScan.vue'
import './style.css'
import { initWebAnalytics } from './utils/webAnalytics'

const app = createApp(DoNotScan).use(i18n).component('LanguageSelect', LanguageSelect)

app.mount('#do-not-scan')
initWebAnalytics()

watch(locale, () => { document.title = `${tr('不要扫描申请')} · Cyberspace Mapping` }, { immediate: true })
