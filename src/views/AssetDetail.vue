<script setup>
import HelpTooltip from '@/components/HelpTooltip.vue'
import { locale, tr } from '../i18n/index.js'

import ServiceLabel from '@/components/ServiceLabel.vue'
import { formatDateTime as formatSystemDateTime } from '../i18n/time.js'
import { computed, markRaw, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  Activity,
  Bolt,
  Check,
  ChevronDown,
  ChevronsUpDown,
  ChevronUp,
  Copy,
  Crosshair,
  ExternalLink,
  Layers,
  Network,
  Radar,
  Search,
  Tags,
} from '@lucide/vue'
import 'apexmaps/apexmaps.css'
import AssetTags from '../components/AssetTags.vue'
import CountryFlag from '../components/CountryFlag.vue'
import { isTagExpired, tagTooltip } from '../utils/assetTags.js'
import IntelEvidence from '../components/IntelEvidence.vue'
import WebTechnologies from '@/components/WebTechnologies.vue'
import WebTechnologyTrademarkNotice from '@/components/WebTechnologyTrademarkNotice.vue'
import AssetFavicon from '@/components/AssetFavicon.vue'
import AssetDomains from '@/components/AssetDomains.vue'
import OsFingerprint from '@/components/OsFingerprint.vue'
import CdnBadge from '@/components/CdnBadge.vue'
import CdnDetailCard from '@/components/CdnDetailCard.vue'
import CellText from '@/components/CellText.vue'
import ColumnSettingsModal from '@/components/ColumnSettingsModal.vue'
import PortDetailPanel from '@/components/PortDetailPanel.vue'
import ServiceProducts from '@/components/ServiceProducts.vue'
import C2ServiceFingerprint from '@/components/C2ServiceFingerprint.vue'
import ThemeToggle from '@/components/ThemeToggle.vue'
import { useTheme } from '@/composables/useTheme'
import { useTableSort } from '@/composables/useTableSort'
import { useColumnVisibility } from '@/composables/useColumnVisibility'
import http from '../utils/http'
import { formatLocation } from '../utils/location'
import ChartCsvExport from '@/components/ChartCsvExport.vue'
import {
  MAP_COUNTRY_NAMES,
  buildSubdivisionMap,
  computeCountryFitBBox,
  countryCenter,
  countryDisplayLabel,
  featureCenter,
  formatCountryDisplayName,
  localizedFeatureLabel,
  normalizeAdmin1Map,
  normalizeWorldMap,
  resolveAssetRegionFeature,
  resolveCountryCodeFromSummary,
  validCoordinate,
} from '../utils/assetMap.js'
import { parseAssetLookupTarget } from '../utils/assetTarget.js'
import {
  formatDetailAutoGeneration,
  shouldTriggerDetailGeneration,
} from '../utils/assetAutoGeneration.js'

const { isDark, resolvedTheme } = useTheme()
const HISTORY_PAGE_SIZE = 50
const PORT_PAGE_SIZE = 20

const ipInput = ref('')
const currentAccess = ref(null)
const canReadWeb = computed(() => currentAccess.value?.read_web_detection !== false)
const canReadService = computed(() => currentAccess.value?.read_service_identification !== false)
const loading = ref(false)
const refreshing = ref(false)
const errorMessage = ref('')
const autoGeneration = ref(null)
const summary = ref(null)
const initialGenerateEnabled = shouldTriggerDetailGeneration(window.location.search)
let assetLoadSeq = 0
let assetAbortController = null
let admin1LoadPromise = null
const ports = ref([])
const portsLoading = ref(false)
const portsTotal = ref(0)
const portsOffset = ref(0)
const selectedPort = ref(null)
const historyLoading = ref(false)
const historyError = ref('')
const historyItems = ref([])
const historyTotal = ref(0)
const historyOffset = ref(0)
const expandedHistoryItemId = ref(null)
const historyDialogRef = ref(null)
const tagDialogRef = ref(null)
const tagCatalog = ref([])
const tagCatalogLoading = ref(false)
const tagActionLoading = ref(false)
const tagError = ref('')
const selectedTagId = ref('')
const mapError = ref('')
const mapLoading = ref(true)
const assetMapComponent = ref(null)
const worldCountriesGeometry = ref(null)
const admin1Index = ref(null)
const mapLevel = ref('region')
const focusedCountryCode = ref('')
const assetMapRef = ref(null)
const mapRenderKey = ref(0)

// 端口表：列显隐记忆（不过期）、页内排序（与搜索页一致的 无→升→降→无）、
// 行尾展开更多观察信息。computed 表头随语言切换更新。
const portColumns = computed(() => [
  { key: 'port', label: tr("端口") },
  { key: 'service', label: canReadService.value ? tr("协议 / 服务") : tr("协议") },
  ...(canReadService.value ? [{ key: 'banner', label: 'Banner' }] : []),
  { key: 'os', label: tr("系统线索") },
  ...(canReadWeb.value ? [{ key: 'tech', label: tr("技术栈") }] : []),
  { key: 'first_seen_at', label: tr("首次发现") },
  { key: 'last_seen_at', label: tr("最近发现") },
  { key: 'source', label: tr("来源") },
])
const { hiddenKeys: portHiddenKeys, visibleColumns: visiblePortColumns, isDefault: portColumnsDefault, toggle: togglePortColumn, reset: resetPortColumns } = useColumnVisibility('network_mapping_asset_port_columns', portColumns)
// table-fixed + 固定列宽：展开行的 colspan 内容不再参与列宽计算，
// 打开/关闭展开行不会引起数据列宽度抖动。
const PORT_COLUMN_WIDTHS = { port: 70, service: 190, banner: 200, os: 140, tech: 160, first_seen_at: 150, last_seen_at: 150, source: 120 }
// The table keeps its minimum width, while expanded evidence follows the
// scroll container's visible width and stays in view during horizontal scrolling.
const portsTableRef = ref(null)
const portsTableWidth = ref(0)
watch(portsTableRef, (node, _previous, onCleanup) => {
  if (!node) return
  const measure = () => { portsTableWidth.value = node.clientWidth }
  measure()
  if (typeof ResizeObserver !== 'undefined') {
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    onCleanup(() => observer.disconnect())
  }
}, { flush: 'post' })
const portSettingsOpen = ref(false)
const portSettingsRef = ref(null)
function openPortSettings() {
  portSettingsOpen.value = true
  portSettingsRef.value?.open()
}
const portsRef = computed(() => ports.value)
const { pageSort: portSort, displayItems: displayPorts, toggle: togglePortSort } = useTableSort(portsRef)
function portSortIcon(key) {
  if (portSort.value.key !== key) return ChevronsUpDown
  return portSort.value.direction === 1 ? ChevronUp : ChevronDown
}
function portSortState(key) {
  if (portSort.value.key !== key) return 'none'
  return portSort.value.direction === 1 ? 'asc' : 'desc'
}
function portAriaSort(key) {
  if (portSort.value.key !== key) return 'none'
  return portSort.value.direction === 1 ? 'ascending' : 'descending'
}
const expandedPortKey = ref(null)
function portRowKey(port) {
  return `${port.protocol || 'unknown'}:${port.port}`
}
function togglePortExpand(port) {
  const key = portRowKey(port)
  expandedPortKey.value = expandedPortKey.value === key ? null : key
}
watch(ports, () => { expandedPortKey.value = null })

const assetIp = ref(new URLSearchParams(window.location.search).get('ip')?.trim() || '')
const copiedIp = ref(false)
let copiedIpTimer = null
const showCdnDetails = ref(false)
const portsPage = computed(() => Math.floor(portsOffset.value / PORT_PAGE_SIZE) + 1)
const portsPages = computed(() => Math.max(1, Math.ceil(portsTotal.value / PORT_PAGE_SIZE)))
const portsRangeStart = computed(() => (portsTotal.value > 0 ? portsOffset.value + 1 : 0))
const portsRangeEnd = computed(() => Math.min(portsTotal.value, portsOffset.value + ports.value.length))
const historyPage = computed(() => Math.floor(historyOffset.value / HISTORY_PAGE_SIZE) + 1)
const historyPages = computed(() => Math.max(1, Math.ceil(historyTotal.value / HISTORY_PAGE_SIZE)))
const assignedTags = computed(() => summary.value?.tags || [])
const assignedTagIds = computed(() => new Set(assignedTags.value.map((tag) => tag.id)))
const availableTags = computed(() => tagCatalog.value.filter((tag) => !assignedTagIds.value.has(tag.id)))
const hasNotableCdn = computed(() => {
  const cdn = summary.value?.cdn
  if (!cdn) return false
  return Boolean(cdn.is_cdn || ['suspected', 'expired'].includes(cdn.status) || cdn.evidence?.length)
})
const ipSearchUrl = computed(() => (
  summary.value?.ip
    ? `/search.html?${new URLSearchParams({ q: `ip = ${JSON.stringify(summary.value.ip)}`, generate: '0' })}`
    : '/search.html'
))
const formattedCoordinates = computed(() => {
  const lat = validCoordinate(summary.value?.latitude, 90)
  const lon = validCoordinate(summary.value?.longitude, 180)
  if (lat === null || lon === null) return ''
  return `${lat.toFixed(4)}, ${lon.toFixed(4)}`
})
async function copyAssetIp() {
  const ip = summary.value?.ip
  if (!ip) return
  try {
    await navigator.clipboard?.writeText(ip)
    copiedIp.value = true
    clearTimeout(copiedIpTimer)
    copiedIpTimer = setTimeout(() => { copiedIp.value = false }, 1600)
  } catch {
    // Ignore clipboard permission failures.
  }
}
const networkOwner = computed(() => {
  if (!summary.value) return '-'
  const asn = summary.value.asn
    ? (/^AS/i.test(summary.value.asn) ? summary.value.asn : `AS${summary.value.asn}`)
    : ''
  return [asn, summary.value.as_org || summary.value.isp].filter(Boolean).join(' · ') || '-'
})
const location = computed(() => {
  if (!summary.value) return '-'
  return formatLocation(summary.value)
})
const assetCountryCode = computed(() => resolveCountryCodeFromSummary(summary.value, worldCountriesGeometry.value))
const assetRegionFeature = computed(() => resolveAssetRegionFeature(summary.value, worldCountriesGeometry.value, admin1Index.value))
const effectiveFocusedCountryCode = computed(() => focusedCountryCode.value || assetCountryCode.value)
const focusedSubdivisions = computed(() => {
  const code = effectiveFocusedCountryCode.value
  return (code && admin1Index.value?.byCountryCode?.get(code)) || []
})
const hasSubdivisionData = computed(() => focusedSubdivisions.value.length > 0)
const activeMapLevel = computed(() => (mapLevel.value === 'region' && hasSubdivisionData.value ? 'region' : 'country'))
const activeMapGeometry = computed(() => {
  if (!worldCountriesGeometry.value) return null
  if (activeMapLevel.value === 'region') {
    return markRaw(buildSubdivisionMap(worldCountriesGeometry.value, admin1Index.value, effectiveFocusedCountryCode.value))
  }
  return worldCountriesGeometry.value
})
const focusedCountryLabel = computed(() => {
  const code = effectiveFocusedCountryCode.value
  if (!code || !worldCountriesGeometry.value) return ''
  return countryDisplayLabel(worldCountriesGeometry.value, code, locale.value)
})
const assetRegionLabel = computed(() => (
  assetRegionFeature.value ? localizedFeatureLabel(assetRegionFeature.value.properties, locale.value) : ''
))
const mapPoint = computed(() => {
  if (!summary.value) return null
  const latitude = validCoordinate(summary.value.latitude, 90)
  const longitude = validCoordinate(summary.value.longitude, 180)
  const matchedRegion = assetRegionFeature.value
  const regionLabel = matchedRegion ? localizedFeatureLabel(matchedRegion.properties, locale.value) : ''
  if (latitude !== null && longitude !== null) {
    return {
      lat: latitude,
      lon: longitude,
      name: summary.value.ip,
      value: 1,
      location: location.value,
      regionLabel,
      precision: summary.value.city_name
        ? tr("城市级定位")
        : (summary.value.region_name || matchedRegion) ? tr("省/州级定位") : tr("坐标定位"),
    }
  }

  const regionCoordinates = featureCenter(matchedRegion)
  if (regionCoordinates) {
    return {
      lat: regionCoordinates[1],
      lon: regionCoordinates[0],
      name: summary.value.ip,
      value: 1,
      location: location.value,
      regionLabel,
      precision: tr("省/州级定位"),
    }
  }

  const countryCode = assetCountryCode.value || String(summary.value.country_code || '').trim().toUpperCase()
  const countryName = String(summary.value.country_name || '').trim()
  const country = MAP_COUNTRY_NAMES[countryCode] || formatCountryDisplayName(countryName)
  if (!country && !countryCode) return null
  return {
    countryCode,
    country,
    name: summary.value.ip,
    value: 1,
    location: location.value,
    regionLabel: '',
    precision: tr("国家/地区级定位"),
  }
})
const mapCoordinates = computed(() => {
  const point = mapPoint.value
  return point ? pointCoordinates(point) : null
})
const mapViewFit = computed(() => {
  if (activeMapLevel.value === 'region' && focusedSubdivisions.value.length) {
    const anchor = effectiveFocusedCountryCode.value === assetCountryCode.value ? mapCoordinates.value : null
    return computeCountryFitBBox(focusedSubdivisions.value, anchor) || 'world'
  }
  return 'world'
})
const mapCsvData = computed(() => ({
  headers: [tr("IP 地址"), tr("地理位置"), tr("省/州"), tr("定位精度"), tr("纬度"), tr("经度")],
  rows: mapPoint.value ? [[
    mapPoint.value.name,
    mapPoint.value.location,
    summary.value?.region_name || assetRegionFeature.value?.properties?.name || '',
    mapPoint.value.precision,
    mapPoint.value.lat ?? null,
    mapPoint.value.lon ?? null
  ]] : []
}))
const regionChoroplethSeries = computed(() => {
  const level = activeMapLevel.value
  const activeRegionId = assetRegionFeature.value?.properties?.id || ''
  const activeIso = assetCountryCode.value
  const currentLocale = locale.value
  const features = activeMapGeometry.value?.features || []
  const palette = level === 'region'
    ? (isDark.value ? ['#283241', '#38465a', '#1d4ed8'] : ['#eef2f6', '#dbe4f0', '#93c5fd'])
    : (isDark.value ? ['#374151', '#374151', '#1e40af'] : ['#e8ecf2', '#e8ecf2', '#bfdbfe'])

  return {
    type: 'choropleth',
    rawName: level === 'region' ? "省/州区划" : "国家和地区",
    get name() { return level === 'region' ? tr("省/州区划") : tr("国家和地区") },
    joinBy: 'id',
    data: features
      .filter((feature) => feature.properties?.id)
      .map((feature) => {
        const props = feature.properties
        const isRegion = props.map_level === 'region'
        const isAssetRegion = isRegion && Boolean(activeRegionId) && props.id === activeRegionId
        const isAssetCountry = !isRegion && Boolean(activeIso) && props.iso_a2 === activeIso
        let value = 1
        if (level === 'region') {
          value = isAssetRegion ? 3 : isRegion ? 2 : 1
        } else {
          value = isAssetCountry ? 3 : 1
        }
        return {
          id: props.id,
          name: props.name,
          label: localizedFeatureLabel(props, currentLocale),
          admin: props.admin || '',
          iso_a2: props.iso_a2 || '',
          iso_3166_2: props.iso_3166_2 || '',
          map_level: props.map_level || 'country',
          isAssetRegion,
          isAssetCountry,
          hasSubdivisions: Boolean(props.iso_a2 && admin1Index.value?.byCountryCode?.get(props.iso_a2)?.length),
          value,
          kind: isRegion ? 'region' : 'country',
        }
      }),
    scale: { type: 'threshold', breaks: [1.5, 2.5], palette },
    stroke: { color: isDark.value ? '#64748b' : '#cbd5e1', width: level === 'region' ? 0.85 : 1 },
  }
})
const mapCanRender = computed(() => Boolean(assetMapComponent.value && activeMapGeometry.value && mapCoordinates.value))
const mapSeries = computed(() => {
  const point = mapPoint.value
  const coordinates = mapCoordinates.value
  if (!point || !coordinates) return [regionChoroplethSeries.value]
  return [regionChoroplethSeries.value, {
    type: 'marker',
    rawName: "资产位置", get name() { return tr("资产位置") },
    shape: 'pin',
    size: 18,
    color: isDark.value ? '#60a5fa' : '#2563eb',
    data: [{
      lon: coordinates[0],
      lat: coordinates[1],
      name: point.name,
      value: point.value,
      kind: 'asset',
      location: point.location,
      regionLabel: point.regionLabel,
      precision: point.precision,
    }],
  }]
})

const mapOptions = computed(() => ({
  theme: { mode: resolvedTheme.value },
  chart: {
    context: 'dashboard',
    animations: { enabled: true },
  },
  geo: {
    map: activeMapGeometry.value,
    keyField: 'id',
    projection: 'plateCarree',
    view: { fit: mapViewFit.value, padding: 24 },
    fill: isDark.value ? '#374151' : '#e8ecf2',
  },
  legend: { show: false },
  tooltip: {
    enabled: true,
    followCursor: true,
    formatter({ name, datum }) {
      if (datum?.kind === 'region') {
        const title = escapeHtml(datum.label || name || datum.name)
        const meta = [datum.admin, datum.iso_3166_2].filter(Boolean).join(' · ')
        const badge = datum.isAssetRegion
          ? `<div style="margin-top:3px;font-size:11px;color:${isDark.value ? '#93c5fd' : '#2563eb'}">${escapeHtml(tr("资产所在省/州"))}</div>`
          : ''
        return `<div style="font-weight:600">${title}</div>${meta ? `<div style="margin-top:2px;opacity:.7;font-size:12px">${escapeHtml(meta)}</div>` : ''}${badge}`
      }
      if (datum?.kind === 'country') {
        const title = escapeHtml(datum.label || name || datum.name)
        const hint = datum.hasSubdivisions
          ? `<div style="margin-top:2px;opacity:.65;font-size:11px">${escapeHtml(tr("点击查看省/州区划"))}</div>`
          : ''
        return `<div style="font-weight:600">${title}</div>${hint}`
      }
      const point = datum || {}
      const coordText = Number.isFinite(point.lat) && Number.isFinite(point.lon)
        ? `${point.lat.toFixed(4)}, ${point.lon.toFixed(4)}`
        : ''
      return `<div style="font-weight:600">${escapeHtml(point.name)}</div>`
        + `<div style="margin-top:2px">${escapeHtml(point.location)}</div>`
        + `${point.regionLabel ? `<div style="margin-top:2px;opacity:.8;font-size:12px">${escapeHtml(tr("省/州"))}：${escapeHtml(point.regionLabel)}</div>` : ''}`
        + `<div style="margin-top:2px;opacity:.65;font-size:12px">${escapeHtml([point.precision, coordText].filter(Boolean).join(' · '))}</div>`
    },
  },
  interaction: {
    zoom: { enabled: true, min: 1, max: 30, controls: { show: true, reset: true } },
    pan: { enabled: true, inertia: false },
    selection: { enabled: false },
  },
  states: {
    hover: {
      enabled: true,
      brightness: 0.08,
      stroke: isDark.value ? '#60a5fa' : '#2563eb',
      strokeWidth: 1.5,
    },
  },
}))

function formatTime(timestamp) {
  if (!timestamp) return '-'
  return formatSystemDateTime(new Date(timestamp))
}

function escapeHtml(value) {
  return String(value || '').replace(/[&<>'"]/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    "'": '&#39;',
    '"': '&quot;',
  })[character])
}

async function ensureAdmin1Map() {
  if (admin1Index.value) return admin1Index.value
  if (!admin1LoadPromise) {
    admin1LoadPromise = fetch(`${import.meta.env.BASE_URL}maps/ne_10m_admin_1_states_provinces.geojson`)
      .then(async (response) => {
        if (!response?.ok) return null
        const normalized = markRaw(normalizeAdmin1Map(await response.json()))
        admin1Index.value = normalized
        if (mapLevel.value === 'region' && focusedSubdivisions.value.length) {
          mapRenderKey.value += 1
        }
        return normalized
      })
      .catch((admin1Error) => {
        console.warn('load admin-1 map subdivisions failed', admin1Error)
        admin1LoadPromise = null
        return null
      })
  }
  return admin1LoadPromise
}

async function loadWorldMap() {
  try {
    // A failed map module must not prevent the asset page from mounting.
    // Admin-1 subdivisions are lazy-loaded only when needed for coordinates/region view.
    const [response, { default: component }] = await Promise.all([
      fetch(`${import.meta.env.BASE_URL}maps/ne_50m_admin_0_map_units.geojson`),
      import('vue-apexmaps'),
    ])
    if (!response.ok) throw new Error(`map data request failed with status ${response.status}`)
    worldCountriesGeometry.value = markRaw(normalizeWorldMap(await response.json()))
    assetMapComponent.value = markRaw(component)
    if (summary.value && (validCoordinate(summary.value.latitude, 90) !== null || summary.value.region_name || assetCountryCode.value)) {
      ensureAdmin1Map()
    }
  } catch (error) {
    console.error('load detailed world map failed', error)
    mapError.value = tr('地图加载失败，请稍后重试。')
  } finally {
    mapLoading.value = false
  }
}

function pointCoordinates(point) {
  if (Number.isFinite(point.lat) && Number.isFinite(point.lon)) return [point.lon, point.lat]
  const center = countryCenter(worldCountriesGeometry.value, point.countryCode, point.country)
  return center || null
}

async function setMapLevel(nextLevel) {
  if (nextLevel === 'region') {
    await ensureAdmin1Map()
    if (!hasSubdivisionData.value) return
  }
  if (mapLevel.value === nextLevel) return
  mapLevel.value = nextLevel
  mapRenderKey.value += 1
}

async function focusAssetLocation() {
  focusedCountryCode.value = assetCountryCode.value
  await ensureAdmin1Map()
  if (hasSubdivisionData.value) {
    mapLevel.value = 'region'
  }
  mapRenderKey.value += 1
}

async function handleMapFeatureClick(payload) {
  const datum = payload?.datum
  if (!datum || datum.kind !== 'country' || !datum.iso_a2) return
  const index = await ensureAdmin1Map()
  const subdivisions = index?.byCountryCode?.get(datum.iso_a2)
  if (!subdivisions?.length) return
  focusedCountryCode.value = datum.iso_a2
  mapLevel.value = 'region'
  mapRenderKey.value += 1
}

watch(assetCountryCode, (code) => {
  focusedCountryCode.value = code || ''
})

function clampCameraOffset(offset, start, end, viewportSize) {
  const visibleEdge = Math.min(64, viewportSize / 3)
  const minimum = visibleEdge - end
  const maximum = viewportSize - visibleEdge - start
  if (minimum > maximum) return (viewportSize - start - end) / 2
  return Math.min(maximum, Math.max(minimum, offset))
}

function constrainLocationMapPan() {
  const map = assetMapRef.value?.map
  const viewport = map?.viewport
  const camera = map?.camera
  const bounds = viewport?.worldBounds
  if (!camera || !bounds) return

  const { k, x, y } = viewport.camera
  const [[left, top], [right, bottom]] = bounds
  const constrainedX = clampCameraOffset(x, k * left, k * right, viewport.width)
  const constrainedY = clampCameraOffset(y, k * top, k * bottom, viewport.height)
  if (Math.abs(constrainedX - x) > 0.5 || Math.abs(constrainedY - y) > 0.5) {
    camera.jumpTo({ k, x: constrainedX, y: constrainedY })
  }
}

function submitIp() {
  const raw = ipInput.value.trim()
  if (!raw) return
  const parsed = parseAssetLookupTarget(raw)
  if (parsed) {
    window.location.assign(parsed.url)
    return
  }
  window.location.assign(`/asset.html?ip=${encodeURIComponent(raw)}`)
}

const autoGenerationNotice = computed(() => formatDetailAutoGeneration(autoGeneration.value, {
  hasData: Boolean(summary.value),
  tr,
  formatTime,
}))

async function triggerAutoGeneration(target, signal, seq) {
  try {
    const response = await http.post('/api/assets/auto-generate', {
      target_kind: 'ip',
      target,
    }, { signal })
    if (seq !== assetLoadSeq || signal.aborted) return null
    const result = response.data?.auto_generation || null
    autoGeneration.value = result
    return result
  } catch (error) {
    if (signal.aborted || error?.code === 'ERR_CANCELED') return null
    return null
  }
}

async function loadAsset({ generate = initialGenerateEnabled, refresh = false } = {}) {
  const seq = ++assetLoadSeq
  assetAbortController?.abort()
  const controller = new AbortController()
  assetAbortController = controller

  if (!refresh) {
    showCdnDetails.value = false
    summary.value = null
    ports.value = []
    portsTotal.value = 0
    portsOffset.value = 0
    autoGeneration.value = null
  }
  errorMessage.value = ''
  if (!assetIp.value) {
    errorMessage.value = tr("请输入需要查看的资产 IP。")
    return
  }
  if (refresh) {
    refreshing.value = true
  } else {
    loading.value = true
  }
  try {
    const [summaryResult, portsResult] = await Promise.allSettled([
      http.get('/api/assets/summary', { params: { ip: assetIp.value }, signal: controller.signal }),
      http.get('/api/assets/ports', {
        params: { ip: assetIp.value, limit: PORT_PAGE_SIZE, offset: 0 },
        signal: controller.signal,
      }),
    ])
    if (seq !== assetLoadSeq || controller.signal.aborted) return
    if (summaryResult.status === 'fulfilled') {
      const summaryData = summaryResult.value.data?.data || {}
      summary.value = summaryData.summary || null
      if (summary.value) {
        summary.value.tags = Array.isArray(summary.value.tags) ? summary.value.tags : []
        if (validCoordinate(summary.value.latitude, 90) !== null || summary.value.region_name || summary.value.country_code) {
          ensureAdmin1Map()
        }
      }
      if (portsResult.status === 'fulfilled') {
        const portsData = portsResult.value.data?.data || {}
        ports.value = portsData.items || []
        portsTotal.value = Number(portsData.total) || 0
        portsOffset.value = 0
      } else if (portsResult.reason?.response?.status !== 404 && portsResult.reason?.code !== 'ERR_CANCELED') {
        errorMessage.value = portsResult.reason?.response?.data?.message || tr("端口数据加载失败。")
      }
      if (generate && !refresh && summaryData.auto_generation_needed) {
        await triggerAutoGeneration(assetIp.value, controller.signal, seq)
      }
    } else {
      const error = summaryResult.reason
      if (error?.code === 'ERR_CANCELED') return
      let responseAutoGen = null
      if (generate && !refresh && error?.response?.data?.auto_generation_needed) {
        responseAutoGen = await triggerAutoGeneration(assetIp.value, controller.signal, seq)
        if (seq !== assetLoadSeq || controller.signal.aborted) return
      }
      const notice = formatDetailAutoGeneration(responseAutoGen || autoGeneration.value, {
        hasData: Boolean(summary.value),
        tr,
        formatTime,
      })
      if (!notice?.suppressesError) {
        errorMessage.value = error?.response?.data?.message || tr("资产聚合数据加载失败。")
      }
    }
  } finally {
    if (seq === assetLoadSeq) {
      loading.value = false
      refreshing.value = false
    }
  }
}

async function loadPorts(offset) {
  portsLoading.value = true
  errorMessage.value = ''
  try {
    const response = await http.get('/api/assets/ports', {
      params: { ip: assetIp.value, limit: PORT_PAGE_SIZE, offset },
    })
    const data = response.data?.data || {}
    ports.value = data.items || []
    portsTotal.value = Number(data.total) || 0
    portsOffset.value = offset
  } catch (error) {
    errorMessage.value = error.response?.data?.message || tr("端口数据加载失败。")
  } finally {
    portsLoading.value = false
  }
}

async function loadHistory(offset = 0) {
  if (!selectedPort.value) return
  expandedHistoryItemId.value = null
  historyLoading.value = true
  historyError.value = ''
  try {
    const response = await http.get('/api/assets/port-history', {
      params: {
        ip: assetIp.value,
        port: selectedPort.value.port,
        protocol: selectedPort.value.protocol || 'unknown',
        limit: HISTORY_PAGE_SIZE,
        offset,
      },
    })
    const data = response.data?.data || {}
    historyItems.value = data.items || []
    historyTotal.value = Number(data.total) || 0
    historyOffset.value = offset
  } catch (error) {
    historyItems.value = []
    historyTotal.value = 0
    historyError.value = error.response?.data?.message || tr("端口历史加载失败。")
  } finally {
    historyLoading.value = false
  }
}

function openHistory(port) {
  selectedPort.value = port
  historyItems.value = []
  historyOffset.value = 0
  expandedHistoryItemId.value = null
  historyDialogRef.value?.showModal()
  loadHistory(0)
}

function hasHistoryDetails(item) {
  return Boolean(item.banner || item.data || item.c2_fingerprint || item.product_identification)
}

function toggleHistoryData(item) {
  if (!hasHistoryDetails(item)) return
  expandedHistoryItemId.value = expandedHistoryItemId.value === item.id ? null : item.id
}

function closeHistory() {
  expandedHistoryItemId.value = null
  historyDialogRef.value?.close()
}

async function loadTagCatalog() {
  tagCatalogLoading.value = true
  tagError.value = ''
  try {
    const response = await http.get('/api/tags')
    tagCatalog.value = response.data?.data?.items || []
  } catch (error) {
    tagError.value = error.response?.data?.message || tr("标签列表加载失败。")
  } finally {
    tagCatalogLoading.value = false
  }
}

function openTagDialog() {
  selectedTagId.value = ''
  tagError.value = ''
  tagDialogRef.value?.showModal()
  loadTagCatalog()
}

function closeTagDialog() {
  tagDialogRef.value?.close()
}

async function assignTag(tagId = selectedTagId.value) {
  if (!tagId) return
  tagActionLoading.value = true
  tagError.value = ''
  try {
    const response = await http.post('/api/assets/tags', { ip: assetIp.value, tag_id: Number(tagId) })
    const tag = response.data?.data?.tag
    if (tag && !assignedTagIds.value.has(tag.id)) summary.value.tags.push(tag)
    selectedTagId.value = ''
  } catch (error) {
    tagError.value = error.response?.data?.message || tr("标签绑定失败。")
  } finally {
    tagActionLoading.value = false
  }
}

async function removeTag(tag) {
  tagActionLoading.value = true
  tagError.value = ''
  try {
    await http.delete(`/api/assets/tags/${tag.id}`, { params: { ip: assetIp.value } })
    summary.value.tags = assignedTags.value.filter((item) => item.id !== tag.id)
  } catch (error) {
    tagError.value = error.response?.data?.message || tr("标签移除失败。")
  } finally {
    tagActionLoading.value = false
  }
}

onBeforeUnmount(() => {
  clearTimeout(copiedIpTimer)
  assetAbortController?.abort()
})

onMounted(() => {
  ipInput.value = assetIp.value
  http.get('/api/access').then((response) => {
    currentAccess.value = response.data?.data || null
  }).catch(() => {})
  loadWorldMap()
  loadAsset()
})

const columnHelp = {
  os: '根据扫描响应推断的操作系统线索，不能等同于已确认的系统版本。',
  tech: '根据 HTTP 响应识别的框架与组件；只反映该端点可观察到的证据。',
  banner: '服务返回的原始问候或响应片段，可能为空或被截断。',
}
</script>

<template>
  <main class="page-shell min-h-screen bg-base-200">
    <div class="mx-auto max-w-screen-2xl space-y-5">
      <header class="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 class="page-title">{{ tr("资产详情") }}</h1>
          <p class="mt-0.5 text-sm opacity-65">{{ tr("展示单个 IP 的网络属性、发现概况和端口服务。") }}</p>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <form class="join w-full sm:w-auto" @submit.prevent="submitIp">
            <label class="input input-sm join-item flex w-full items-center gap-2 sm:w-64">
              <Search class="size-3.5 shrink-0 opacity-50" aria-hidden="true" />
              <input
                v-model="ipInput"
                class="min-w-0 flex-1 font-mono text-xs"
                :aria-label="tr(&quot;快速跳转 IP 或域名&quot;)"
                :placeholder="tr(&quot;输入 IP 或域名，如 example.com&quot;)"
              />
            </label>
            <button class="btn btn-neutral btn-sm join-item" :disabled="loading">{{ loading ? tr("加载中") : tr("搜索") }}</button>
          </form>
          <div class="hidden h-5 w-px bg-base-300 sm:block" aria-hidden="true"></div>
          <LanguageSelect />
          <ThemeToggle />
          <a href="/search.html" class="btn btn-ghost btn-sm">{{ tr("返回搜索") }}</a>
          <a href="/" class="btn btn-ghost btn-sm">{{ tr("仪表盘") }}</a>
        </div>
      </header>

      <div v-if="errorMessage" role="alert" class="alert alert-error"><span>{{ errorMessage }}</span></div>

      <div
        v-if="autoGenerationNotice"
        role="status"
        class="alert alert-soft flex flex-wrap items-center justify-between gap-3 text-sm"
        :class="autoGenerationNotice.tone === 'warning' ? 'alert-warning' : 'alert-info'"
      >
        <span>{{ autoGenerationNotice.message }}</span>
        <div class="flex flex-wrap items-center gap-2">
          <a
            v-if="autoGenerationNotice.taskId"
            :href="`/task/${encodeURIComponent(autoGenerationNotice.taskId)}`"
            class="btn btn-outline btn-xs"
            target="_blank"
            rel="noopener noreferrer"
          >{{ tr("查看任务") }}</a>
          <button
            v-if="autoGenerationNotice.showRefresh"
            type="button"
            class="btn btn-neutral btn-xs"
            :disabled="loading || refreshing"
            @click="loadAsset({ generate: false, refresh: true })"
          >{{ tr("刷新数据") }}</button>
        </div>
      </div>

      <div v-if="loading" class="flex justify-center py-24"><span class="loading loading-spinner loading-lg"></span></div>

      <template v-else-if="summary">
        <section class="rounded-xl border border-base-300 bg-base-100 p-5 shadow-sm">
          <div class="flex flex-wrap items-start justify-between gap-4">
            <div class="min-w-0 flex-1">
              <p class="text-xs font-medium uppercase tracking-wide opacity-55">{{ tr("IP 地址") }}</p>
              <div class="mt-1 flex flex-wrap items-center gap-2">
                <h2 class="break-all font-mono text-2xl font-bold tracking-tight sm:text-3xl">{{ summary.ip }}</h2>
                <button
                  type="button"
                  class="btn btn-ghost btn-xs btn-square"
                  :aria-label="tr(&quot;复制 IP&quot;)"
                  :title="copiedIp ? tr(&quot;已复制&quot;) : tr(&quot;复制 IP&quot;)"
                  @click="copyAssetIp"
                >
                  <Check v-if="copiedIp" class="size-3.5 text-success" aria-hidden="true" />
                  <Copy v-else class="size-3.5 opacity-70" aria-hidden="true" />
                </button>
                <a
                  :href="ipSearchUrl"
                  class="btn btn-ghost btn-xs gap-1 font-normal opacity-75 hover:opacity-100"
                >
                  <ExternalLink class="size-3" aria-hidden="true" />
                  {{ tr("在搜索中查看") }}
                </a>
                <IntelEvidence :intel="summary.intel" :label="tr(&quot;IP 情报&quot;)" />
              </div>

              <div class="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm">
                <span class="inline-flex items-center gap-1.5">
                  <CountryFlag :code="summary.country_code" />
                  <span>{{ location }}</span>
                </span>
                <span v-if="networkOwner !== '-'" class="opacity-35" aria-hidden="true">·</span>
                <span v-if="networkOwner !== '-'" class="break-words opacity-80">{{ networkOwner }}</span>
                <CdnBadge v-if="hasNotableCdn" :cdn="summary.cdn" show-expired />
              </div>

              <div v-if="assignedTags.length" class="mt-3">
                <AssetTags :tags="assignedTags" />
              </div>
            </div>

            <div v-if="summary.can_manage_tags" class="flex shrink-0 flex-wrap items-center gap-2">
              <button type="button" class="btn btn-outline btn-sm gap-1.5" @click="openTagDialog">
                <Tags class="size-3.5" aria-hidden="true" />
                {{ tr("管理标签") }}
              </button>
            </div>
          </div>

          <div class="mt-5 grid grid-cols-2 gap-3 border-t border-base-300/80 pt-4" :class="canReadService ? 'lg:grid-cols-4' : 'lg:grid-cols-3'">
            <div class="flex items-center justify-between gap-3 rounded-lg bg-base-200/60 px-4 py-3">
              <div class="min-w-0">
                <p class="text-xs opacity-65">{{ tr("端口总数") }}</p>
                <p class="mt-1 text-2xl font-semibold tabular-nums">{{ summary.port_count }}</p>
              </div>
              <span class="flex size-9 shrink-0 items-center justify-center rounded-lg border border-base-300/60 bg-base-100 text-base-content/60">
                <Network class="size-4" aria-hidden="true" />
              </span>
            </div>
            <div v-if="canReadService" class="flex items-center justify-between gap-3 rounded-lg bg-base-200/60 px-4 py-3">
              <div class="min-w-0">
                <p class="text-xs opacity-65">{{ tr("识别服务") }}</p>
                <p class="mt-1 text-2xl font-semibold tabular-nums">{{ summary.service_count }}</p>
              </div>
              <span class="flex size-9 shrink-0 items-center justify-center rounded-lg border border-base-300/60 bg-base-100 text-base-content/60">
                <Layers class="size-4" aria-hidden="true" />
              </span>
            </div>
            <div class="flex items-center justify-between gap-3 rounded-lg bg-base-200/60 px-4 py-3">
              <div class="min-w-0">
                <p class="text-xs opacity-65">{{ tr("数据来源") }}</p>
                <p class="mt-1 text-2xl font-semibold tabular-nums">{{ summary.scanner_count }}</p>
              </div>
              <span class="flex size-9 shrink-0 items-center justify-center rounded-lg border border-base-300/60 bg-base-100 text-base-content/60">
                <Radar class="size-4" aria-hidden="true" />
              </span>
            </div>
            <div class="flex items-center justify-between gap-3 rounded-lg bg-base-200/60 px-4 py-3">
              <div class="min-w-0">
                <p class="text-xs opacity-65">{{ tr("观察记录") }}</p>
                <p class="mt-1 text-2xl font-semibold tabular-nums">{{ summary.observation_count }}</p>
              </div>
              <span class="flex size-9 shrink-0 items-center justify-center rounded-lg border border-base-300/60 bg-base-100 text-base-content/60">
                <Activity class="size-4" aria-hidden="true" />
              </span>
            </div>
          </div>
        </section>

        <div class="grid items-start gap-5 xl:grid-cols-12">
          <section class="min-w-0 rounded-xl border border-base-300 bg-base-100 p-5 shadow-sm xl:col-span-7 2xl:col-span-8">
            <div class="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 class="font-semibold">{{ tr("IP 地理位置") }}</h2>
                <p class="mt-0.5 text-xs opacity-65">
                  {{ mapPoint?.precision || tr("未提供可用的地理位置") }}
                  <template v-if="activeMapLevel === 'region' && focusedCountryLabel">
                    · {{ tr("当前视图：{0}", [focusedCountryLabel]) }}
                  </template>
                  <template v-else-if="assetRegionLabel">
                    · {{ assetRegionLabel }}
                  </template>
                </p>
              </div>
              <div class="flex flex-wrap items-center gap-2">
                <div v-if="mapCanRender && !mapError" class="join" role="group" :aria-label="tr(&quot;地图层级&quot;)">
                  <button
                    type="button"
                    class="btn btn-xs join-item"
                    :class="activeMapLevel === 'country' ? 'btn-neutral' : 'btn-outline'"
                    :aria-pressed="activeMapLevel === 'country'"
                    @click="setMapLevel('country')"
                  >
                    {{ tr("国家/地区") }}
                  </button>
                  <button
                    type="button"
                    class="btn btn-xs join-item"
                    :class="activeMapLevel === 'region' ? 'btn-neutral' : 'btn-outline'"
                    :disabled="!hasSubdivisionData"
                    :aria-pressed="activeMapLevel === 'region'"
                    @click="setMapLevel('region')"
                  >
                    {{ tr("省/州") }}
                  </button>
                </div>
                <button
                  v-if="mapCanRender && !mapError && effectiveFocusedCountryCode && effectiveFocusedCountryCode !== assetCountryCode"
                  type="button"
                  class="btn btn-ghost btn-xs gap-1"
                  @click="focusAssetLocation"
                >
                  <Crosshair class="size-3.5" aria-hidden="true" />
                  {{ tr("回到资产位置") }}
                </button>
                <ChartCsvExport
                  :filename="`asset-${summary.ip}-location`"
                  :data="mapCsvData"
                  :disabled="loading"
                />
              </div>
            </div>
            <component
              v-if="mapCanRender && !mapError"
              :is="assetMapComponent"
              :key="mapRenderKey"
              ref="assetMapRef"
              class="mt-4 h-[380px] touch-none overflow-hidden rounded-lg border border-base-300 bg-base-200/40"
              :options="mapOptions"
              :series="mapSeries"
              :height="380"
              @feature-click="handleMapFeatureClick"
              @pan-end="constrainLocationMapPan"
              @zoom="constrainLocationMapPan"
              @resized="constrainLocationMapPan"
            />
            <div v-else-if="mapError" class="mt-4 flex h-[220px] items-center justify-center rounded-lg bg-base-200/60 text-sm opacity-60">{{ mapError }}</div>
            <div v-else-if="mapLoading" class="mt-4 flex h-[220px] items-center justify-center"><span class="loading loading-spinner loading-md"></span></div>
            <div v-else-if="mapPoint" class="mt-4 flex h-[220px] items-center justify-center rounded-lg bg-base-200/60 text-sm opacity-60">{{ tr("地图暂时无法加载：未找到该国家的边界数据。") }}</div>
            <div v-else class="mt-4 flex h-[220px] items-center justify-center rounded-lg bg-base-200/60 text-sm opacity-60">{{ tr("暂无该 IP 的地理位置数据。") }}</div>

            <div v-if="mapPoint" class="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-base-200/50 px-3 py-2 text-xs">
              <div class="flex flex-wrap items-center gap-2">
                <span class="inline-flex items-center gap-1.5 font-medium">
                  <CountryFlag :code="summary.country_code" />
                  <span>{{ location }}</span>
                </span>
                <span v-if="formattedCoordinates" class="font-mono tabular-nums opacity-65">{{ formattedCoordinates }}</span>
              </div>
              <span v-if="mapCanRender && !mapError" class="opacity-55">{{ tr("点击国家可切换至省/州级视图") }}</span>
            </div>
          </section>

          <aside class="min-w-0 space-y-5 xl:col-span-5 2xl:col-span-4">
            <section class="rounded-xl border border-base-300 bg-base-100 p-5 shadow-sm">
              <h2 class="font-semibold">{{ tr("网络与发现") }}</h2>

              <p class="mt-4 text-xs font-semibold uppercase tracking-wide opacity-50">{{ tr("网络属性") }}</p>
              <dl class="mt-2.5 grid grid-cols-[6.75rem_minmax(0,1fr)] gap-x-3 gap-y-2.5 text-sm">
                <dt class="opacity-60">{{ tr("ASN / AS 组织") }}</dt>
                <dd class="min-w-0 break-words">{{ networkOwner }}</dd>
                <dt class="opacity-60">ISP</dt>
                <dd class="min-w-0 break-words">{{ summary.isp || '-' }}</dd>
                <dt class="opacity-60">{{ tr("地理位置") }}</dt>
                <dd class="inline-flex min-w-0 items-center gap-1.5">
                  <CountryFlag :code="summary.country_code" />
                  <span class="break-words">{{ location }}</span>
                </dd>
                <template v-if="summary.region_name || assetRegionLabel">
                  <dt class="opacity-60">{{ tr("省/州") }}</dt>
                  <dd class="min-w-0 break-words">{{ assetRegionLabel || summary.region_name }}</dd>
                </template>
                <template v-if="formattedCoordinates">
                  <dt class="opacity-60">{{ tr("经纬度") }}</dt>
                  <dd class="font-mono text-xs tabular-nums opacity-85">{{ formattedCoordinates }}</dd>
                </template>
              </dl>

              <div class="my-4 border-t border-base-300/80"></div>

              <p class="text-xs font-semibold uppercase tracking-wide opacity-50">{{ tr("发现与指纹") }}</p>
              <dl class="mt-2.5 grid grid-cols-[6.75rem_minmax(0,1fr)] gap-x-3 gap-y-2.5 text-sm">
                <dt class="opacity-60">{{ tr("首次发现") }}</dt>
                <dd class="tabular-nums">{{ formatTime(summary.first_seen_at) }}</dd>
                <dt class="opacity-60">{{ tr("最近发现") }}</dt>
                <dd class="tabular-nums">{{ formatTime(summary.last_seen_at) }}</dd>
                <dt class="opacity-60">{{ tr("推测操作系统") }}</dt>
                <dd><OsFingerprint compact :value="summary.os" /></dd>
                <template v-if="summary.cdn">
                  <dt class="opacity-60">CDN</dt>
                  <dd class="flex flex-wrap items-center gap-2">
                    <CdnBadge :cdn="summary.cdn" show-expired />
                    <span v-if="!summary.cdn.is_cdn && !['suspected', 'expired'].includes(summary.cdn.status)" class="badge badge-ghost badge-sm">
                      {{ tr('非 CDN') }}
                    </span>
                    <button
                      v-if="!hasNotableCdn"
                      type="button"
                      class="link link-hover text-xs opacity-65"
                      @click="showCdnDetails = !showCdnDetails"
                    >
                      {{ showCdnDetails ? tr("收起详情") : tr("查看判定详情") }}
                    </button>
                  </dd>
                </template>
              </dl>
            </section>

            <section class="rounded-xl border border-base-300 bg-base-100 p-5 shadow-sm">
              <div class="mb-3 flex items-center justify-between gap-2">
                <h2 class="font-semibold">{{ tr("关联域名") }}</h2>
                <span class="badge badge-ghost badge-sm tabular-nums">{{ summary.domains?.length || 0 }}</span>
              </div>
              <div :class="(summary.domains?.length || 0) > 6 ? 'max-h-48 overflow-y-auto pr-1' : ''">
                <AssetDomains
                  :domains="summary.domains"
                  list-class="grid gap-x-4 gap-y-1.5 sm:grid-cols-2 xl:grid-cols-1 2xl:grid-cols-2"
                />
              </div>
            </section>
          </aside>
        </div>

        <CdnDetailCard v-if="summary.cdn && (hasNotableCdn || showCdnDetails)" :cdn="summary.cdn" />

        <section class="rounded-xl border border-base-300 bg-base-100 shadow-sm">
          <div class="flex flex-wrap items-center justify-between gap-3 border-b border-base-300 px-5 py-3.5">
            <div class="flex flex-wrap items-center gap-2">
              <h2 class="font-semibold">{{ tr("端口与服务") }}</h2>
              <span class="badge badge-ghost badge-sm tabular-nums">{{ tr("共") }} {{ portsTotal }} {{ tr("条") }}</span>
              <HelpTooltip
                class="text-xs opacity-60"
                :content="tr(&quot;端点按 IP、端口和传输协议区分；被动识别只证明观察到协议流量，不代表源端口开放。&quot;)"
              >
                {{ tr("说明") }}
              </HelpTooltip>
            </div>
            <button
              type="button"
              class="btn btn-ghost btn-xs gap-1.5"
              :aria-label="tr(&quot;管理显示列&quot;)"
              :title="tr(&quot;管理显示列&quot;)"
              :aria-expanded="portSettingsOpen"
              @click="openPortSettings"
            >
              <Bolt class="size-3.5 transition-transform duration-300 ease-out" :class="portSettingsOpen ? 'rotate-180' : ''" aria-hidden="true" />
              <span>{{ tr("列设置") }}</span>
            </button>
          </div>
          <div v-if="portsLoading" class="flex justify-center py-16"><span class="loading loading-spinner loading-lg"></span></div>
          <div v-else-if="ports.length === 0" class="py-16 text-center text-sm opacity-60">{{ tr("暂无端口观察记录。") }}</div>
          <div v-else ref="portsTableRef" class="overflow-x-auto">
            <table class="table table-fixed w-full min-w-[1080px]">
              <colgroup>
                <col v-for="column in visiblePortColumns" :key="column.key" :style="{ width: column.key === 'tech' && visiblePortColumns.at(-1)?.key === 'tech' ? undefined : `${PORT_COLUMN_WIDTHS[column.key]}px` }">
                <col style="width: 120px">
              </colgroup>
              <thead>
                <tr>
                  <th v-for="column in visiblePortColumns" :key="column.key" :aria-sort="portAriaSort(column.key)">
                    <button type="button" class="flex w-full items-center gap-1 overflow-hidden" @click="togglePortSort(column.key)">
                      <HelpTooltip v-if="columnHelp[column.key]" :content="tr(columnHelp[column.key])">{{ column.label }}</HelpTooltip>
                      <span v-else class="truncate">{{ column.label }}</span>
                      <Transition name="sort-chevron" mode="out-in">
                        <component :is="portSortIcon(column.key)" :key="portSortState(column.key)" class="size-3.5 shrink-0" aria-hidden="true" />
                      </Transition>
                    </button>
                  </th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                <template v-for="(port, index) in displayPorts" :key="portRowKey(port)">
                  <tr
                    class="transition-colors hover:bg-base-200/60"
                    :class="expandedPortKey === portRowKey(port) ? 'bg-primary/5' : (index % 2 === 1 ? 'bg-base-200/35' : '')"
                  >
                    <template v-for="column in visiblePortColumns" :key="column.key">
                      <td v-if="column.key === 'port'"><span class="font-mono font-semibold tabular-nums">{{ port.port }}</span><IntelEvidence :intel="port.intel" :label="tr(&quot;端点情报&quot;)" /></td>
                      <td v-else-if="column.key === 'service'">
                        <div class="flex items-center gap-1.5">
                          <AssetFavicon v-if="port.favicon" :ip="summary.ip" :port="port.port" :protocol="port.protocol" :icon-md5="port.icon_md5" :size="16" />
                          <div>{{ port.protocol || '-' }}<span v-if="port.service || port.data?.service_detection_status === 'incomplete'"> · <ServiceLabel :service="port.service" :data="port.data" :products="port.products || []" :identification="port.product_identification" /></span><ServiceProducts v-else :products="port.products || []" :identification="port.product_identification" compact /></div>
                        </div>
                        <div v-if="port.service_stale" class="mt-1 text-xs text-warning">{{ tr("服务信息早于最近端口观察") }}</div>
                      </td>
                      <td v-else-if="column.key === 'banner'" class="max-w-xs"><CellText :text="port.banner || '-'" /></td>
                      <td v-else-if="column.key === 'os'"><OsFingerprint compact :value="port.os" /></td>
                      <td v-else-if="column.key === 'tech'"><WebTechnologies compact :value="port.web" /></td>
                      <td v-else-if="column.key === 'first_seen_at'" class="whitespace-nowrap tabular-nums">{{ formatTime(port.first_seen_at) }}</td>
                      <td v-else-if="column.key === 'last_seen_at'" class="whitespace-nowrap tabular-nums">{{ formatTime(port.last_seen_at) }}</td>
                      <td v-else-if="column.key === 'source'">
                        <div>{{ port.source }}</div>
                        <div v-if="port.service_source" class="text-xs opacity-60">{{ tr("服务：") }}{{ port.service_source }}</div>
                      </td>
                    </template>
                    <td class="whitespace-nowrap">
                      <div class="flex items-center justify-end gap-1">
                        <button class="btn btn-ghost btn-sm" @click="openHistory(port)">{{ tr("历史") }}</button>
                        <button
                          type="button"
                          class="btn btn-ghost btn-sm btn-square"
                          :aria-label="expandedPortKey === portRowKey(port) ? tr(&quot;收起详情&quot;) : tr(&quot;展开详情&quot;)"
                          :aria-expanded="expandedPortKey === portRowKey(port)"
                          @click="togglePortExpand(port)"
                        >
                          <Transition name="sort-chevron" mode="out-in">
                            <ChevronUp v-if="expandedPortKey === portRowKey(port)" key="up" class="size-4" aria-hidden="true" />
                            <ChevronDown v-else key="down" class="size-4" aria-hidden="true" />
                          </Transition>
                        </button>
                      </div>
                    </td>
                  </tr>
                  <tr>
                    <td :colspan="visiblePortColumns.length + 1" class="p-0">
                      <Transition name="port-detail">
                        <div v-show="expandedPortKey === portRowKey(port)" class="port-detail-transition sticky left-0" :style="{ width: portsTableWidth ? `${portsTableWidth}px` : '100%' }">
                          <div class="max-h-[36rem] overflow-y-auto border-t border-base-300/60 bg-base-200/60 p-4">
                            <PortDetailPanel :port="port" :ip="summary.ip" :can-read-web="canReadWeb" :can-read-service="canReadService" />
                          </div>
                        </div>
                      </Transition>
                    </td>
                  </tr>
                </template>
              </tbody>
            </table>
          </div>
          <div v-if="portsTotal > PORT_PAGE_SIZE" class="flex flex-wrap items-center justify-between gap-3 border-t border-base-300 px-5 py-3">
            <span class="text-xs opacity-60 tabular-nums">{{ tr("显示第 {0}–{1} 条，共 {2} 条", [portsRangeStart, portsRangeEnd, portsTotal]) }}</span>
            <div class="flex items-center gap-2">
              <span class="text-xs opacity-60 tabular-nums">{{ tr("第") }} {{ portsPage }} / {{ portsPages }} {{ tr("页") }}</span>
              <button class="btn btn-sm" :disabled="portsLoading || portsOffset === 0" @click="loadPorts(Math.max(0, portsOffset - PORT_PAGE_SIZE))">{{ tr("上一页") }}</button>
              <button class="btn btn-sm" :disabled="portsLoading || portsOffset + PORT_PAGE_SIZE >= portsTotal" @click="loadPorts(portsOffset + PORT_PAGE_SIZE)">{{ tr("下一页") }}</button>
            </div>
          </div>
          <ColumnSettingsModal
            ref="portSettingsRef"
            :columns="portColumns"
            :hidden-keys="portHiddenKeys"
            :is-default="portColumnsDefault"
            @toggle="togglePortColumn"
            @reset="resetPortColumns"
            @close="portSettingsOpen = false"
          />
        </section>
      </template>
      <WebTechnologyTrademarkNotice v-if="canReadWeb" :endpoints="ports" />
    </div>
  </main>

  <dialog ref="historyDialogRef" class="modal">
    <div class="modal-box w-[calc(100vw-2rem)] max-w-6xl">
      <div class="flex items-center justify-between gap-3">
        <div>
          <h3 class="text-lg font-bold">{{ tr("端口观察历史") }}</h3>
          <p class="font-mono text-sm opacity-65">{{ assetIp }}:{{ selectedPort?.port }} / {{ selectedPort?.protocol || 'unknown' }}</p>
        </div>
        <button class="btn btn-ghost btn-sm" @click="closeHistory">{{ tr("关闭") }}</button>
      </div>

      <div v-if="historyError" role="alert" class="alert alert-error mt-4"><span>{{ historyError }}</span></div>
      <div v-if="historyLoading" class="flex justify-center py-16"><span class="loading loading-spinner loading-lg"></span></div>
      <div v-else-if="historyItems.length === 0 && !historyError" class="py-16 text-center opacity-60">{{ tr("暂无历史记录。") }}</div>
      <div v-else class="mt-5 overflow-x-auto">
        <table class="table table-sm table-zebra">
          <thead><tr><th>{{ tr("时间") }}</th><th>{{ tr("类型") }}</th><th>{{ tr("状态") }}</th><th>{{ canReadService ? tr("协议 / 服务") : tr("协议") }}</th><th>{{ tr("来源") }}</th><th>{{ tr("扫描器") }}</th><th>{{ tr("任务") }}</th><th>{{ tr("数据") }}</th></tr></thead>
          <tbody>
            <template v-for="item in historyItems" :key="item.id">
              <tr>
                <td class="whitespace-nowrap">{{ formatTime(item.observed_at) }}</td>
                <td><span class="badge badge-outline">{{ item.kind === 'service' ? tr("服务") : tr("端口") }}</span></td>
                <td>{{ item.state }}</td>
                <td>{{ item.protocol || '-' }}<span v-if="item.service || item.data?.service_detection_status === 'incomplete'"> · <ServiceLabel :service="item.service" :data="item.data" :products="item.products || []" :identification="item.product_identification" /></span><ServiceProducts v-else :products="item.products || []" :identification="item.product_identification" compact /></td>
                <td>{{ item.source }}</td>
                <td>{{ item.scanner_name || '-' }}</td>
                <td><a class="link font-mono text-xs" :href="`/task/${item.task_id}`">{{ item.task_id.slice(0, 8) }}</a></td>
                <td>
                  <button
                    v-if="hasHistoryDetails(item)"
                    type="button"
                    class="btn btn-ghost btn-xs"
                    :aria-expanded="expandedHistoryItemId === item.id"
                    :aria-controls="`history-data-${item.id}`"
                    @click="toggleHistoryData(item)"
                  >
                    {{ expandedHistoryItemId === item.id ? tr("收起") : tr("查看") }}
                  </button>
                  <span v-else>-</span>
                </td>
              </tr>
              <tr>
                <td :id="`history-data-${item.id}`" colspan="8" class="bg-base-200/60 p-0">
                  <Transition name="history-detail">
                    <div v-show="expandedHistoryItemId === item.id" class="history-detail-transition">
                      <div class="max-h-72 overflow-auto p-4 text-xs">
                        <ServiceProducts v-if="item.product_identification" class="mb-3" :products="item.products || []" :identification="item.product_identification" />
                        <C2ServiceFingerprint v-else-if="item.c2_fingerprint" class="mb-3" :value="item.c2_fingerprint" />
                        <section v-if="item.banner">
                          <h4 class="font-semibold">Banner</h4>
                          <pre class="mt-2 whitespace-pre-wrap break-all font-mono">{{ item.banner }}</pre>
                        </section>
                        <section v-if="item.data" :class="item.banner ? 'mt-4 border-t border-base-300 pt-4' : ''">
                          <h4 class="font-semibold">{{ tr("原始数据") }}</h4>
                          <pre class="mt-2 whitespace-pre-wrap break-all font-mono">{{ JSON.stringify(item.data, null, 2) }}</pre>
                        </section>
                      </div>
                    </div>
                  </Transition>
                </td>
              </tr>
            </template>
          </tbody>
        </table>
      </div>

      <div v-if="historyTotal > HISTORY_PAGE_SIZE" class="mt-5 flex items-center justify-end gap-3">
        <span class="text-sm opacity-60">{{ tr("第") }} {{ historyPage }} / {{ historyPages }} {{ tr("页") }}</span>
        <button class="btn btn-sm" :disabled="historyLoading || historyOffset === 0" @click="loadHistory(Math.max(0, historyOffset - HISTORY_PAGE_SIZE))">{{ tr("上一页") }}</button>
        <button class="btn btn-sm" :disabled="historyLoading || historyOffset + HISTORY_PAGE_SIZE >= historyTotal" @click="loadHistory(historyOffset + HISTORY_PAGE_SIZE)">{{ tr("下一页") }}</button>
      </div>
    </div>
    <form method="dialog" class="modal-backdrop"><button @click="closeHistory">{{ tr("关闭") }}</button></form>
  </dialog>

  <dialog ref="tagDialogRef" class="modal">
    <div class="modal-box w-[calc(100vw-2rem)] max-w-3xl">
      <div class="flex items-start justify-between gap-3">
        <div>
          <h3 class="text-lg font-bold">{{ tr("绑定资产标签") }}</h3>
          <p class="mt-1 font-mono text-sm opacity-65">{{ assetIp }}</p>
        </div>
        <button type="button" class="btn btn-ghost btn-sm" @click="closeTagDialog">{{ tr("关闭") }}</button>
      </div>

      <div v-if="tagError" role="alert" class="alert alert-error mt-4 text-sm"><span>{{ tagError }}</span></div>
      <div v-if="tagCatalogLoading" class="flex justify-center py-12"><span class="loading loading-spinner loading-md"></span></div>

      <div v-else class="mt-5 space-y-5">
        <section>
          <h4 class="text-sm font-semibold">{{ tr("已绑定标签") }}</h4>
          <div v-if="assignedTags.length" class="mt-2 flex flex-wrap gap-2">
            <button
              v-for="tag in assignedTags"
              :key="tag.id"
              type="button"
              class="btn btn-sm"
              :class="[tag.kind === 'malicious' ? 'btn-error' : tag.kind === 'benign' ? 'btn-success' : 'btn-info', isTagExpired(tag) ? 'btn-outline border-dashed opacity-75' : '']"
              :disabled="tagActionLoading"
              :title="`${tag.category_name || tr('未分类')} · ${tagTooltip(tag)} (${tr('点击移除')})`"
              @click="removeTag(tag)"
            >
              {{ tag.name }}<span v-if="isTagExpired(tag)" class="opacity-80">({{ tr('已过期') }})</span> ×
            </button>
          </div>
          <p v-else class="mt-2 text-sm opacity-60">{{ tr("该 IP 暂无标签。") }}</p>
        </section>

        <section class="rounded-lg bg-base-200/60 p-4">
          <h4 class="text-sm font-semibold">{{ tr("添加已有标签") }}</h4>
          <div class="mt-3 flex flex-col gap-2 sm:flex-row">
            <select v-model="selectedTagId" class="select select-bordered w-full" :disabled="tagActionLoading || availableTags.length === 0">
              <option value="">{{ availableTags.length ? tr("选择标签") : tr("没有可添加的标签") }}</option>
              <option v-for="tag in availableTags" :key="tag.id" :value="tag.id">{{ tag.category_name || tr("未分类") }} · {{ tag.name }}</option>
            </select>
            <button type="button" class="btn btn-neutral" :disabled="tagActionLoading || !selectedTagId" @click="assignTag()">{{ tr("添加") }}</button>
          </div>
        </section>

        <div class="flex items-center justify-between gap-3 rounded-lg border border-base-300 p-4 text-sm">
          <span class="opacity-65">{{ tr("标签分类、名称和风险属性由标签中心统一维护。") }}</span>
          <a class="btn btn-ghost btn-sm" href="/admin/tags">{{ tr("打开标签管理") }}</a>
        </div>
      </div>
    </div>
    <form method="dialog" class="modal-backdrop"><button>{{ tr("关闭") }}</button></form>
  </dialog>
</template>

<style>
.history-detail-enter-active,
.history-detail-leave-active {
  overflow: hidden;
  transition: max-height 180ms ease, opacity 180ms ease;
}

.history-detail-enter-from,
.history-detail-leave-to {
  max-height: 0;
  opacity: 0;
}

.history-detail-enter-to,
.history-detail-leave-from {
  max-height: 18rem;
  opacity: 1;
}

@media (prefers-reduced-motion: reduce) {
  .history-detail-enter-active,
  .history-detail-leave-active {
    transition: none;
  }
}

.port-detail-enter-active,
.port-detail-leave-active {
  overflow: hidden;
  transition: max-height 240ms ease, opacity 240ms ease;
}
.port-detail-enter-from,
.port-detail-leave-to {
  max-height: 0;
  opacity: 0;
}
.port-detail-enter-to,
.port-detail-leave-from {
  max-height: 40rem;
  opacity: 1;
}
@media (prefers-reduced-motion: reduce) {
  .port-detail-enter-active,
  .port-detail-leave-active {
    transition: none;
  }
}

.sort-chevron-enter-active,
.sort-chevron-leave-active {
  transition: opacity 150ms ease, transform 150ms ease;
}
.sort-chevron-enter-from {
  opacity: 0;
  transform: translateY(2px);
}
.sort-chevron-leave-to {
  opacity: 0;
  transform: translateY(-2px);
}
@media (prefers-reduced-motion: reduce) {
  .sort-chevron-enter-active,
  .sort-chevron-leave-active {
    transition: none;
  }
}
</style>
