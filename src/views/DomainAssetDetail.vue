<script setup>
import { computed, markRaw, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Crosshair,
  ExternalLink,
  FileText,
  Globe,
  Network,
  Radar,
  Search,
  Server,
} from '@lucide/vue'
import 'apexmaps/apexmaps.css'
import { locale, tr } from '../i18n/index.js'
import { formatDateTime as formatSystemDateTime } from '../i18n/time.js'
import CountryFlag from '../components/CountryFlag.vue'
import IntelEvidence from '../components/IntelEvidence.vue'
import WebTechnologies from '@/components/WebTechnologies.vue'
import WebTechnologyTrademarkNotice from '@/components/WebTechnologyTrademarkNotice.vue'
import CdnBadge from '@/components/CdnBadge.vue'
import CdnDetailCard from '@/components/CdnDetailCard.vue'
import ServiceProducts from '@/components/ServiceProducts.vue'
import ThemeToggle from '@/components/ThemeToggle.vue'
import ChartCsvExport from '@/components/ChartCsvExport.vue'
import { useTheme } from '@/composables/useTheme'
import http from '../utils/http'
import { formatLocation } from '../utils/location'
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
import {
  assetUrlForDomain,
  assetUrlForIp,
  normalizeDomainTarget,
  parseAssetLookupTarget,
} from '../utils/assetTarget.js'
import {
  formatDetailAutoGeneration,
  shouldTriggerDetailGeneration,
} from '../utils/assetAutoGeneration.js'

const { isDark, resolvedTheme } = useTheme()

const targetInput = ref('')
const currentAccess = ref(null)
const canReadWeb = computed(() => currentAccess.value?.read_web_detection !== false)
const canReadService = computed(() => currentAccess.value?.read_service_identification !== false)

const loading = ref(false)
const refreshing = ref(false)
const errorMessage = ref('')
const autoGeneration = ref(null)
const summary = ref(null)
const endpoints = ref([])
const dnsRecords = ref([])
const resolvedIps = ref([])
const initialGenerateEnabled = shouldTriggerDetailGeneration(window.location.search)
let domainLoadSeq = 0
let domainAbortController = null
let admin1LoadPromise = null

const expandedEndpointKey = ref(null)
const selectedRecordType = ref('ALL')
const activeRecordsOnly = ref(false)
const showCdnDetails = ref(false)

const copiedValue = ref('')
let copiedTimer = null

const mapError = ref('')
const mapLoading = ref(true)
const assetMapComponent = ref(null)
const worldCountriesGeometry = ref(null)
const admin1Index = ref(null)
const mapLevel = ref('region')
const userSelectedMapLevel = ref(false)
const focusedCountryCode = ref('')
const assetMapRef = ref(null)
const mapRenderKey = ref(0)

const rawDomainParam = new URLSearchParams(window.location.search).get('domain')?.trim() || ''
const assetDomain = ref(normalizeDomainTarget(rawDomainParam) || rawDomainParam.toLowerCase().replace(/\.+$/, ''))

const hasNotableCdn = computed(() => {
  const cdn = summary.value?.cdn
  if (!cdn) return false
  return Boolean(cdn.is_cdn || ['suspected', 'expired'].includes(cdn.status) || cdn.evidence?.length)
})

const networkOwner = computed(() => {
  if (!summary.value) return '-'
  const asn = summary.value.asn
    ? (/^AS/i.test(summary.value.asn) ? summary.value.asn : `AS${summary.value.asn}`)
    : ''
  return [asn, summary.value.as_org || summary.value.isp].filter(Boolean).join(' · ') || '-'
})

const primaryLocation = computed(() => {
  if (!summary.value) return '-'
  return formatLocation(summary.value)
})

const domainSearchUrl = computed(() => (
  summary.value?.domain
    ? `/search.html?${new URLSearchParams({ q: `domain = ${JSON.stringify(summary.value.domain)}`, generate: '0' })}`
    : '/search.html'
))

const domainDiscoveryUrl = computed(() => (
  summary.value?.domain ? `/domains/${encodeURIComponent(summary.value.domain)}` : '/domain-discovery'
))

// Pure geometric resolution decoupled from locale so switching languages never re-runs point-in-polygon scans.
const mapNodeGeometries = computed(() => {
  if (!summary.value) return []
  const worldMap = worldCountriesGeometry.value
  const admin1 = admin1Index.value

  const sourceNodes = resolvedIps.value.length ? resolvedIps.value : [summary.value]
  const resolved = []
  for (const node of sourceNodes) {
    const labelName = node.ip || summary.value.domain
    const nodeLocation = formatLocation(node)
    const countryCode = resolveCountryCodeFromSummary(node, worldMap)
    const regionFeature = resolveAssetRegionFeature(node, worldMap, admin1)
    const lat = validCoordinate(node.latitude, 90)
    const lon = validCoordinate(node.longitude, 180)
    if (lat !== null && lon !== null) {
      resolved.push({
        lat,
        lon,
        name: labelName,
        countryCode,
        regionFeature,
        regionId: regionFeature?.properties?.id || '',
        location: nodeLocation,
        asn: formatNodeNetwork(node),
        portCount: node.port_count ?? null,
        precisionKind: node.city_name ? 'city' : (node.region_name || regionFeature) ? 'region' : 'coords',
      })
      continue
    }

    const regionCoords = featureCenter(regionFeature)
    if (regionCoords) {
      resolved.push({
        lat: regionCoords[1],
        lon: regionCoords[0],
        name: labelName,
        countryCode,
        regionFeature,
        regionId: regionFeature?.properties?.id || '',
        location: nodeLocation,
        asn: formatNodeNetwork(node),
        portCount: node.port_count ?? null,
        precisionKind: 'region',
      })
      continue
    }

    const countryName = String(node.country_name || '').trim()
    const country = MAP_COUNTRY_NAMES[countryCode] || formatCountryDisplayName(countryName)
    const fallbackCenter = (countryCode || country) ? countryCenter(worldMap, countryCode, country) : null
    if (fallbackCenter) {
      resolved.push({
        lat: fallbackCenter[1],
        lon: fallbackCenter[0],
        name: labelName,
        countryCode,
        regionFeature: null,
        regionId: '',
        location: nodeLocation,
        asn: formatNodeNetwork(node),
        portCount: node.port_count ?? null,
        precisionKind: 'country',
      })
    }
  }
  return resolved
})

const mapNodePoints = computed(() => {
  const currentLocale = locale.value
  return mapNodeGeometries.value.map((item) => ({
    lat: item.lat,
    lon: item.lon,
    name: item.name,
    countryCode: item.countryCode,
    regionId: item.regionId,
    regionLabel: item.regionFeature ? localizedFeatureLabel(item.regionFeature.properties, currentLocale) : '',
    location: item.location,
    asn: item.asn,
    portCount: item.portCount,
    precision: item.precisionKind === 'city'
      ? tr("城市级定位")
      : item.precisionKind === 'region'
        ? tr("省/州级定位")
        : item.precisionKind === 'coords'
          ? tr("坐标定位")
          : tr("国家/地区级定位"),
  }))
})

const nodeCountryCodes = computed(() => {
  const codes = new Set()
  for (const point of mapNodePoints.value) {
    if (point.countryCode) codes.add(point.countryCode)
  }
  return codes
})

const nodeRegionIds = computed(() => {
  const ids = new Set()
  for (const point of mapNodePoints.value) {
    if (point.regionId) ids.add(point.regionId)
  }
  return ids
})

const primaryCountryCode = computed(() => (
  mapNodePoints.value.find((p) => p.countryCode)?.countryCode
  || resolveCountryCodeFromSummary(summary.value, worldCountriesGeometry.value)
))

const isMultiCountryDomain = computed(() => nodeCountryCodes.value.size > 1)
const effectiveFocusedCountryCode = computed(() => focusedCountryCode.value || primaryCountryCode.value)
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

const mapViewFit = computed(() => {
  if (activeMapLevel.value === 'region' && focusedSubdivisions.value.length) {
    const firstInCountry = mapNodePoints.value.find((p) => p.countryCode === effectiveFocusedCountryCode.value)
    const anchor = firstInCountry ? [firstInCountry.lon, firstInCountry.lat] : null
    return computeCountryFitBBox(focusedSubdivisions.value, anchor) || 'world'
  }
  return 'world'
})

const mapCsvData = computed(() => ({
  headers: [tr("域名"), tr("解析 IP"), tr("地理位置"), tr("省/州"), tr("定位精度"), tr("纬度"), tr("经度")],
  rows: mapNodePoints.value.map((point) => [
    summary.value?.domain || assetDomain.value,
    point.name,
    point.location,
    point.regionLabel || '',
    point.precision,
    point.lat ?? null,
    point.lon ?? null,
  ]),
}))

const regionChoroplethSeries = computed(() => {
  const level = activeMapLevel.value
  const activeRegions = nodeRegionIds.value
  const activeCountries = nodeCountryCodes.value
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
        const isAssetRegion = isRegion && activeRegions.has(props.id)
        const isAssetCountry = !isRegion && Boolean(props.iso_a2) && activeCountries.has(props.iso_a2)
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

const mapCanRender = computed(() => Boolean(assetMapComponent.value && activeMapGeometry.value && mapNodePoints.value.length))

const mapSeries = computed(() => {
  if (!mapNodePoints.value.length) return [regionChoroplethSeries.value]
  return [regionChoroplethSeries.value, {
    type: 'marker',
    rawName: "资产位置",
    get name() { return tr("资产位置") },
    shape: 'pin',
    size: 16,
    color: isDark.value ? '#60a5fa' : '#2563eb',
    data: mapNodePoints.value.map((point) => ({
      lon: point.lon,
      lat: point.lat,
      name: point.name,
      value: 1,
      kind: 'asset',
      location: point.location,
      regionLabel: point.regionLabel,
      asn: point.asn,
      portCount: point.portCount,
      precision: point.precision,
    })),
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
          ? `<div style="margin-top:3px;font-size:11px;color:${isDark.value ? '#93c5fd' : '#2563eb'}">${escapeHtml(tr("解析节点所在省/州"))}</div>`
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
        + `${point.asn && point.asn !== '-' ? `<div style="margin-top:2px;opacity:.8;font-size:12px">${escapeHtml(point.asn)}</div>` : ''}`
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

const recordTypes = computed(() => {
  const counts = new Map()
  for (const record of dnsRecords.value) {
    counts.set(record.record_type, (counts.get(record.record_type) || 0) + 1)
  }
  return [...counts.entries()].map(([type, count]) => ({ type, count }))
})

const hasInactiveRecords = computed(() => dnsRecords.value.some((record) => record.state !== 'active'))

const filteredDnsRecords = computed(() => dnsRecords.value.filter((record) => {
  if (activeRecordsOnly.value && record.state !== 'active') return false
  if (selectedRecordType.value !== 'ALL' && record.record_type !== selectedRecordType.value) return false
  return true
}))

function formatTime(timestamp) {
  if (!timestamp) return '-'
  const value = typeof timestamp === 'number' && timestamp > 0 && timestamp < 1e12 ? timestamp * 1000 : timestamp
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '-' : formatSystemDateTime(date)
}

function formatNodeNetwork(node) {
  if (!node) return '-'
  const asn = node.asn ? (/^AS/i.test(node.asn) ? node.asn : `AS${node.asn}`) : ''
  return [asn, node.as_org || node.isp].filter(Boolean).join(' · ') || '-'
}

function endpointUrl(item) {
  const scheme = item.scheme || 'https'
  const port = item.port
  const isDefault = port == null || (scheme === 'http' && port === 80) || (scheme === 'https' && port === 443)
  return isDefault ? `${scheme}://${item.domain}` : `${scheme}://${item.domain}:${port}`
}

function endpointRowKey(item, index) {
  return item.endpoint_key || `${item.scheme || 'https'}:${item.port || 0}:${index}`
}

function toggleEndpointExpand(item, index) {
  const key = endpointRowKey(item, index)
  expandedEndpointKey.value = expandedEndpointKey.value === key ? null : key
}

function statusClass(code) {
  if (!code) return 'badge-ghost'
  if (code >= 200 && code < 300) return 'badge-success'
  if (code >= 300 && code < 400) return 'badge-info'
  if (code >= 400 && code < 500) return 'badge-warning'
  return 'badge-error'
}

function endpointHeaders(item) {
  if (Array.isArray(item.http_headers) && item.http_headers.length) {
    return item.http_headers.slice(0, 20).map((header) => {
      if (typeof header === 'string') return header
      return `${header.name || header.key || ''}: ${header.value ?? ''}`
    })
  }
  if (Array.isArray(item.http_header) && item.http_header.length) {
    return item.http_header.slice(0, 20)
  }
  return []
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

async function copyText(value) {
  if (!value) return
  try {
    await navigator.clipboard?.writeText(value)
    copiedValue.value = value
    clearTimeout(copiedTimer)
    copiedTimer = setTimeout(() => { copiedValue.value = '' }, 1600)
  } catch {
    // Ignore clipboard permission failures.
  }
}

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

async function ensureAdmin1Map() {
  if (admin1Index.value) return admin1Index.value
  if (!admin1LoadPromise) {
    admin1LoadPromise = fetch(`${import.meta.env.BASE_URL}maps/ne_10m_admin_1_states_provinces.geojson`)
      .then(async (response) => {
        if (!response?.ok) return null
        const normalized = markRaw(normalizeAdmin1Map(await response.json()))
        admin1Index.value = normalized
        if (!userSelectedMapLevel.value && !isMultiCountryDomain.value && focusedSubdivisions.value.length) {
          mapLevel.value = 'region'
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

async function setMapLevel(nextLevel) {
  if (nextLevel === 'region') {
    await ensureAdmin1Map()
    if (!hasSubdivisionData.value) return
  }
  userSelectedMapLevel.value = true
  if (mapLevel.value === nextLevel) return
  mapLevel.value = nextLevel
  mapRenderKey.value += 1
}

async function focusAssetLocation() {
  focusedCountryCode.value = primaryCountryCode.value
  userSelectedMapLevel.value = false
  if (!isMultiCountryDomain.value) {
    await ensureAdmin1Map()
  }
  mapLevel.value = isMultiCountryDomain.value ? 'country' : (hasSubdivisionData.value ? 'region' : 'country')
  mapRenderKey.value += 1
}

async function handleMapFeatureClick(payload) {
  const datum = payload?.datum
  if (!datum || datum.kind !== 'country' || !datum.iso_a2) return
  const index = await ensureAdmin1Map()
  const subdivisions = index?.byCountryCode?.get(datum.iso_a2)
  if (!subdivisions?.length) return
  focusedCountryCode.value = datum.iso_a2
  userSelectedMapLevel.value = true
  mapLevel.value = 'region'
  mapRenderKey.value += 1
}

function submitTarget() {
  const parsed = parseAssetLookupTarget(targetInput.value)
  if (!parsed) {
    errorMessage.value = tr("请输入有效的 IP 地址或域名。")
    return
  }
  window.location.assign(parsed.url)
}

async function loadWorldMap() {
  try {
    const [response, { default: component }] = await Promise.all([
      fetch(`${import.meta.env.BASE_URL}maps/ne_50m_admin_0_map_units.geojson`),
      import('vue-apexmaps'),
    ])
    if (!response.ok) throw new Error(`map data request failed with status ${response.status}`)
    worldCountriesGeometry.value = markRaw(normalizeWorldMap(await response.json()))
    assetMapComponent.value = markRaw(component)
    if (summary.value && !isMultiCountryDomain.value && (mapNodeGeometries.value.length > 0 || summary.value.country_code)) {
      ensureAdmin1Map()
    }
  } catch (error) {
    console.error('load detailed world map failed', error)
    mapError.value = tr('地图加载失败，请稍后重试。')
  } finally {
    mapLoading.value = false
  }
}

const autoGenerationNotice = computed(() => formatDetailAutoGeneration(autoGeneration.value, {
  hasData: Boolean(summary.value),
  tr,
  formatTime,
}))

async function triggerAutoGeneration(target, signal, seq) {
  try {
    const response = await http.post('/api/assets/auto-generate', {
      target_kind: 'domain',
      target,
    }, { signal })
    if (seq !== domainLoadSeq || signal.aborted) return null
    const result = response.data?.auto_generation || null
    autoGeneration.value = result
    return result
  } catch (error) {
    if (signal.aborted || error?.code === 'ERR_CANCELED') return null
    return null
  }
}

async function loadDomainAsset({ generate = initialGenerateEnabled, refresh = false } = {}) {
  const seq = ++domainLoadSeq
  domainAbortController?.abort()
  const controller = new AbortController()
  domainAbortController = controller

  if (!refresh) {
    showCdnDetails.value = false
    expandedEndpointKey.value = null
    selectedRecordType.value = 'ALL'
    activeRecordsOnly.value = false
    summary.value = null
    endpoints.value = []
    dnsRecords.value = []
    resolvedIps.value = []
    autoGeneration.value = null
  }
  errorMessage.value = ''

  if (!assetDomain.value) {
    errorMessage.value = tr("请输入需要查看的域名。")
    return
  }

  if (refresh) {
    refreshing.value = true
  } else {
    loading.value = true
  }
  try {
    const response = await http.get('/api/assets/domain-summary', {
      params: { domain: assetDomain.value },
      signal: controller.signal,
    })
    if (seq !== domainLoadSeq || controller.signal.aborted) return
    const data = response.data?.data || {}
    summary.value = data.summary || null
    endpoints.value = Array.isArray(data.endpoints) ? data.endpoints : []
    dnsRecords.value = Array.isArray(data.dns_records) ? data.dns_records : []
    resolvedIps.value = Array.isArray(data.resolved_ips) ? data.resolved_ips : []
    if (summary.value && !isMultiCountryDomain.value && (mapNodeGeometries.value.length > 0 || summary.value.country_code)) {
      ensureAdmin1Map()
    }
    if (generate && !refresh && data.auto_generation_needed) {
      await triggerAutoGeneration(assetDomain.value, controller.signal, seq)
    }
  } catch (error) {
    if (seq !== domainLoadSeq || controller.signal.aborted || error?.code === 'ERR_CANCELED') return
    let responseAutoGen = null
    if (generate && !refresh && error?.response?.data?.auto_generation_needed) {
      responseAutoGen = await triggerAutoGeneration(assetDomain.value, controller.signal, seq)
      if (seq !== domainLoadSeq || controller.signal.aborted) return
    }
    const notice = formatDetailAutoGeneration(responseAutoGen || autoGeneration.value, {
      hasData: Boolean(summary.value),
      tr,
      formatTime,
    })
    if (!notice?.suppressesError) {
      errorMessage.value = error.response?.data?.message || tr("域名资产聚合数据加载失败。")
    }
  } finally {
    if (seq === domainLoadSeq) {
      loading.value = false
      refreshing.value = false
    }
  }
}

watch([primaryCountryCode, isMultiCountryDomain], ([code, multi]) => {
  const prevCode = focusedCountryCode.value
  const prevLevel = mapLevel.value
  focusedCountryCode.value = code || ''
  if (!userSelectedMapLevel.value) {
    mapLevel.value = multi ? 'country' : (hasSubdivisionData.value ? 'region' : 'country')
  }
  if (prevCode !== focusedCountryCode.value || prevLevel !== mapLevel.value) {
    mapRenderKey.value += 1
  }
})

onBeforeUnmount(() => {
  clearTimeout(copiedTimer)
  domainAbortController?.abort()
})

onMounted(() => {
  targetInput.value = assetDomain.value
  http.get('/api/access').then((response) => {
    currentAccess.value = response.data?.data || null
  }).catch(() => {})
  loadWorldMap()
  loadDomainAsset()
})
</script>

<template>
  <main class="page-shell min-h-screen bg-base-200">
    <div class="mx-auto max-w-screen-2xl space-y-5">
      <header class="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 class="page-title">{{ tr("域名资产详情") }}</h1>
          <p class="mt-0.5 text-sm opacity-65">{{ tr("展示单个域名的解析记录、关联 IP、地理分布与 Web / TLS 端点。") }}</p>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <form class="join w-full sm:w-auto" @submit.prevent="submitTarget">
            <label class="input input-sm join-item flex w-full items-center gap-2 sm:w-72">
              <Search class="size-3.5 shrink-0 opacity-50" aria-hidden="true" />
              <input
                v-model="targetInput"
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
            @click="loadDomainAsset({ generate: false, refresh: true })"
          >{{ tr("刷新数据") }}</button>
        </div>
      </div>

      <div v-if="loading" class="flex justify-center py-24"><span class="loading loading-spinner loading-lg"></span></div>

      <template v-else-if="summary">
        <section class="rounded-xl border border-base-300 bg-base-100 p-5 shadow-sm">
          <div class="flex flex-wrap items-start justify-between gap-4">
            <div class="min-w-0 flex-1">
              <p class="text-xs font-medium uppercase tracking-wide opacity-55">{{ tr("域名") }}</p>
              <div class="mt-1 flex flex-wrap items-center gap-2">
                <h2 class="break-all font-mono text-2xl font-bold tracking-tight sm:text-3xl">{{ summary.domain }}</h2>
                <button
                  type="button"
                  class="btn btn-ghost btn-xs btn-square"
                  :aria-label="tr(&quot;复制域名&quot;)"
                  :title="copiedValue === summary.domain ? tr(&quot;已复制&quot;) : tr(&quot;复制域名&quot;)"
                  @click="copyText(summary.domain)"
                >
                  <Check v-if="copiedValue === summary.domain" class="size-3.5 text-success" aria-hidden="true" />
                  <Copy v-else class="size-3.5 opacity-70" aria-hidden="true" />
                </button>
                <a
                  :href="domainSearchUrl"
                  class="btn btn-ghost btn-xs gap-1 font-normal opacity-75 hover:opacity-100"
                >
                  <ExternalLink class="size-3" aria-hidden="true" />
                  {{ tr("在搜索中查看") }}
                </a>
                <a
                  v-if="summary.can_view_discovery"
                  :href="domainDiscoveryUrl"
                  class="btn btn-ghost btn-xs gap-1 font-normal opacity-75 hover:opacity-100"
                >
                  <Network class="size-3" aria-hidden="true" />
                  {{ tr("域名关联") }}
                </a>
                <IntelEvidence :intel="summary.intel" :label="tr(&quot;域名情报&quot;)" />
              </div>

              <div class="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm">
                <span v-if="primaryLocation !== '-'" class="inline-flex items-center gap-1.5">
                  <CountryFlag :code="summary.country_code" />
                  <span>{{ primaryLocation }}</span>
                </span>
                <span v-if="primaryLocation !== '-' && networkOwner !== '-'" class="opacity-35" aria-hidden="true">·</span>
                <span v-if="networkOwner !== '-'" class="break-words opacity-80">{{ networkOwner }}</span>
                <CdnBadge v-if="hasNotableCdn" :cdn="summary.cdn" :fronting="summary.cdn_fronting" show-expired />
                <span v-if="summary.cname_chain?.length" class="badge badge-outline badge-sm font-mono">
                  CNAME → {{ summary.cname_chain[0] }}
                </span>
              </div>
            </div>
          </div>

          <div class="mt-5 grid grid-cols-2 gap-3 border-t border-base-300/80 pt-4 lg:grid-cols-4">
            <div class="flex items-center justify-between gap-3 rounded-lg bg-base-200/60 px-4 py-3">
              <div class="min-w-0">
                <p class="text-xs opacity-65">{{ tr("域名端点") }}</p>
                <p class="mt-1 text-2xl font-semibold tabular-nums">{{ summary.endpoint_count }}</p>
              </div>
              <span class="flex size-9 shrink-0 items-center justify-center rounded-lg border border-base-300/60 bg-base-100 text-base-content/60">
                <Globe class="size-4" aria-hidden="true" />
              </span>
            </div>
            <div class="flex items-center justify-between gap-3 rounded-lg bg-base-200/60 px-4 py-3">
              <div class="min-w-0">
                <p class="text-xs opacity-65">{{ tr("解析 IP") }}</p>
                <p class="mt-1 text-2xl font-semibold tabular-nums">{{ summary.resolved_ip_count }}</p>
              </div>
              <span class="flex size-9 shrink-0 items-center justify-center rounded-lg border border-base-300/60 bg-base-100 text-base-content/60">
                <Server class="size-4" aria-hidden="true" />
              </span>
            </div>
            <div class="flex items-center justify-between gap-3 rounded-lg bg-base-200/60 px-4 py-3">
              <div class="min-w-0">
                <p class="text-xs opacity-65">{{ tr("DNS 记录") }}</p>
                <p class="mt-1 text-2xl font-semibold tabular-nums">
                  {{ summary.active_dns_count }}
                  <span v-if="summary.dns_record_count > summary.active_dns_count" class="text-xs font-normal opacity-60">
                    / {{ summary.dns_record_count }}
                  </span>
                </p>
              </div>
              <span class="flex size-9 shrink-0 items-center justify-center rounded-lg border border-base-300/60 bg-base-100 text-base-content/60">
                <FileText class="size-4" aria-hidden="true" />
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
          </div>
        </section>

        <div class="grid items-start gap-5 xl:grid-cols-12">
          <section class="min-w-0 rounded-xl border border-base-300 bg-base-100 p-5 shadow-sm xl:col-span-7 2xl:col-span-8">
            <div class="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 class="font-semibold">{{ tr("解析节点地理分布") }}</h2>
                <p class="mt-0.5 text-xs opacity-65">
                  <template v-if="mapNodePoints.length">
                    {{ tr("已标注 {0} 个解析节点", [mapNodePoints.length]) }}
                    <template v-if="activeMapLevel === 'region' && focusedCountryLabel">
                      · {{ tr("当前视图：{0}", [focusedCountryLabel]) }}
                    </template>
                  </template>
                  <template v-else>{{ tr("未提供可用的地理位置") }}</template>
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
                  v-if="mapCanRender && !mapError && effectiveFocusedCountryCode && effectiveFocusedCountryCode !== primaryCountryCode"
                  type="button"
                  class="btn btn-ghost btn-xs gap-1"
                  @click="focusAssetLocation"
                >
                  <Crosshair class="size-3.5" aria-hidden="true" />
                  {{ tr("回到资产位置") }}
                </button>
                <ChartCsvExport
                  :filename="`domain-${summary.domain}-nodes`"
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
            <div v-else class="mt-4 flex h-[220px] items-center justify-center rounded-lg bg-base-200/60 text-sm opacity-60">{{ tr("暂无该域名的节点地理位置数据。") }}</div>

            <div v-if="mapNodePoints.length" class="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-base-200/50 px-3 py-2 text-xs">
              <div class="flex flex-wrap items-center gap-2">
                <span v-if="primaryLocation !== '-'" class="inline-flex items-center gap-1.5 font-medium">
                  <CountryFlag :code="summary.country_code" />
                  <span>{{ primaryLocation }}</span>
                </span>
                <span v-if="nodeCountryCodes.size > 1" class="opacity-65">
                  {{ tr("覆盖 {0} 个国家/地区", [nodeCountryCodes.size]) }}
                </span>
              </div>
              <span v-if="mapCanRender && !mapError" class="opacity-55">{{ tr("点击国家可切换至省/州级视图") }}</span>
            </div>
          </section>

          <aside class="min-w-0 space-y-5 xl:col-span-5 2xl:col-span-4">
            <section class="rounded-xl border border-base-300 bg-base-100 p-5 shadow-sm">
              <div class="mb-3 flex items-center justify-between gap-2">
                <h2 class="font-semibold">{{ tr("解析 IP") }}</h2>
                <span class="badge badge-ghost badge-sm tabular-nums">{{ resolvedIps.length }}</span>
              </div>
              <div v-if="resolvedIps.length" class="space-y-2" :class="resolvedIps.length > 4 ? 'max-h-60 overflow-y-auto pr-1' : ''">
                <div
                  v-for="item in resolvedIps"
                  :key="item.ip"
                  class="group/ip rounded-lg border border-base-300/70 bg-base-200/40 px-3 py-2.5 transition-colors hover:bg-base-200/70"
                >
                  <div class="flex items-center justify-between gap-2">
                    <div class="flex min-w-0 items-center gap-1.5">
                      <a
                        :href="assetUrlForIp(item.ip)"
                        class="link link-hover truncate font-mono text-sm font-semibold"
                      >
                        {{ item.ip }}
                      </a>
                      <button
                        type="button"
                        class="inline-flex shrink-0 cursor-pointer items-center justify-center rounded p-0.5 opacity-0 transition-opacity hover:bg-base-300/60 group-hover/ip:opacity-75 focus-visible:opacity-100 hover:!opacity-100"
                        :aria-label="tr(&quot;复制 IP&quot;)"
                        :title="copiedValue === item.ip ? tr(&quot;已复制&quot;) : tr(&quot;复制 IP&quot;)"
                        @click="copyText(item.ip)"
                      >
                        <Check v-if="copiedValue === item.ip" class="size-3 text-success" aria-hidden="true" />
                        <Copy v-else class="size-3" aria-hidden="true" />
                      </button>
                    </div>
                    <div class="flex shrink-0 items-center gap-1">
                      <span v-if="item.port_count > 0" class="badge badge-info badge-soft badge-xs tabular-nums">
                        {{ item.port_count }} {{ tr("个端口") }}
                      </span>
                      <span v-if="item.from_dns" class="badge badge-ghost badge-xs">DNS</span>
                    </div>
                  </div>
                  <div class="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs opacity-70">
                    <span v-if="formatLocation(item) !== '-'" class="inline-flex items-center gap-1">
                      <CountryFlag :code="item.country_code" />
                      <span>{{ formatLocation(item) }}</span>
                    </span>
                    <span v-if="formatNodeNetwork(item) !== '-'" class="truncate">{{ formatNodeNetwork(item) }}</span>
                  </div>
                </div>
              </div>
              <p v-else class="text-sm opacity-60">{{ tr("暂无关联的解析 IP 地址。") }}</p>
            </section>

            <section class="rounded-xl border border-base-300 bg-base-100 p-5 shadow-sm">
              <h2 class="font-semibold">{{ tr("解析与网络概况") }}</h2>
              <dl class="mt-3.5 grid grid-cols-[6.75rem_minmax(0,1fr)] gap-x-3 gap-y-2.5 text-sm">
                <dt class="opacity-60">{{ tr("CNAME 链路") }}</dt>
                <dd class="min-w-0">
                  <div v-if="summary.cname_chain?.length" class="flex flex-wrap items-center gap-1 font-mono text-xs">
                    <template v-for="(cname, idx) in summary.cname_chain" :key="cname">
                      <span v-if="idx > 0" class="opacity-45">→</span>
                      <a :href="assetUrlForDomain(cname)" class="link link-hover break-all">{{ cname }}</a>
                    </template>
                  </div>
                  <span v-else class="opacity-60">-</span>
                </dd>
                <dt class="opacity-60">{{ tr("ASN / AS 组织") }}</dt>
                <dd class="min-w-0 break-words">{{ networkOwner }}</dd>
                <dt class="opacity-60">{{ tr("首次发现") }}</dt>
                <dd class="tabular-nums">{{ formatTime(summary.first_seen_at) }}</dd>
                <dt class="opacity-60">{{ tr("最近发现") }}</dt>
                <dd class="tabular-nums">{{ formatTime(summary.last_seen_at) }}</dd>
                <template v-if="summary.cdn">
                  <dt class="opacity-60">CDN</dt>
                  <dd class="flex flex-wrap items-center gap-2">
                    <CdnBadge :cdn="summary.cdn" :fronting="summary.cdn_fronting" show-expired />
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
          </aside>
        </div>

        <CdnDetailCard v-if="summary.cdn && (hasNotableCdn || showCdnDetails)" :cdn="summary.cdn" />

        <section class="rounded-xl border border-base-300 bg-base-100 shadow-sm">
          <div class="flex flex-wrap items-center justify-between gap-2 border-b border-base-300 px-5 py-3.5">
            <div class="flex items-center gap-2">
              <h2 class="font-semibold">{{ tr("域名端点") }}</h2>
              <span class="badge badge-ghost badge-sm tabular-nums">{{ tr("共") }} {{ endpoints.length }} {{ tr("条") }}</span>
            </div>
            <span class="text-xs opacity-60">{{ tr("按协议方案与端口区分的 SNI / HTTP 虚拟主机端点") }}</span>
          </div>

          <div v-if="endpoints.length === 0" class="py-12 text-center text-sm opacity-60">
            {{ tr("暂无该域名的 Web / TLS 端点探测记录。") }}
          </div>
          <div v-else class="overflow-x-auto">
            <table class="table table-sm w-full min-w-[920px]">
              <thead>
                <tr>
                  <th>{{ tr("域名端点") }}</th>
                  <th>{{ tr("状态与标题") }}</th>
                  <th>{{ tr("关联 IP / CDN") }}</th>
                  <th>{{ tr("TLS 证书") }}</th>
                  <th v-if="canReadWeb">{{ tr("技术栈") }}</th>
                  <th>{{ tr("最近发现") }}</th>
                  <th class="w-12"></th>
                </tr>
              </thead>
              <tbody>
                <template v-for="(item, index) in endpoints" :key="endpointRowKey(item, index)">
                  <tr
                    class="transition-colors hover:bg-base-200/60"
                    :class="expandedEndpointKey === endpointRowKey(item, index) ? 'bg-primary/5' : (index % 2 === 1 ? 'bg-base-200/35' : '')"
                  >
                    <td class="align-top">
                      <div class="flex items-start gap-2">
                        <img
                          v-if="item.icon_md5"
                          :key="item.icon_md5"
                          :src="`/api/assets/domain-favicon?icon_md5=${encodeURIComponent(item.icon_md5)}`"
                          alt=""
                          class="mt-0.5 size-4 shrink-0 rounded-xs object-contain"
                          loading="lazy"
                          @error="$event.target.style.display = 'none'"
                        />
                        <div class="min-w-0">
                          <div class="break-all font-mono text-sm font-medium">{{ endpointUrl(item) }}</div>
                          <div class="mt-0.5 flex flex-wrap gap-1 text-xs opacity-70">
                            <span class="badge badge-outline badge-xs">{{ item.scheme }}</span>
                            <span class="badge badge-ghost badge-xs font-mono tabular-nums">{{ item.port }}/{{ item.protocol || 'tcp' }}</span>
                            <span v-if="item.sni && item.sni !== item.domain" class="font-mono">SNI: {{ item.sni }}</span>
                          </div>
                        </div>
                      </div>
                    </td>
                    <td class="max-w-xs align-top">
                      <div class="flex flex-wrap items-center gap-1.5">
                        <span v-if="item.http_status_code" class="badge badge-xs font-mono" :class="statusClass(item.http_status_code)">
                          {{ item.http_status_code }}
                        </span>
                        <span class="break-words text-sm font-medium">{{ item.title || (canReadService ? item.banner : '') || '-' }}</span>
                      </div>
                      <div v-if="item.final_url" class="mt-0.5 truncate font-mono text-xs opacity-60" :title="item.final_url">
                        {{ item.final_url }}
                      </div>
                    </td>
                    <td class="align-top">
                      <a v-if="item.ip" :href="assetUrlForIp(item.ip)" class="link link-hover font-mono text-xs font-medium">{{ item.ip }}</a>
                      <span v-else class="text-xs opacity-50">-</span>
                      <div v-if="item.resolved_ips?.length > 1" class="mt-0.5 text-xs opacity-60">
                        {{ tr('共 {0} 个解析 IP', [item.resolved_ips.length]) }}
                      </div>
                      <div class="mt-1 flex flex-wrap gap-1">
                        <span v-if="item.cdn_flag" class="badge badge-warning badge-xs">
                          CDN{{ item.cdn?.provider ? `: ${item.cdn.provider}` : '' }}
                        </span>
                      </div>
                    </td>
                    <td class="max-w-xs align-top text-xs">
                      <template v-if="item.tls_subject || item.tls_issuer">
                        <div class="truncate font-mono" :title="item.tls_subject">{{ item.tls_subject || '-' }}</div>
                        <div class="truncate opacity-60" :title="item.tls_issuer">{{ item.tls_issuer || '' }}</div>
                        <div class="mt-1 flex flex-wrap gap-1">
                          <span v-if="item.tls_hostname_match === true" class="badge badge-success badge-xs">{{ tr('域名匹配') }}</span>
                          <span v-else-if="item.tls_hostname_match === false" class="badge badge-warning badge-xs">{{ tr('证书不匹配') }}</span>
                          <span v-if="item.tls_self_signed" class="badge badge-ghost badge-xs">{{ tr('自签名') }}</span>
                        </div>
                      </template>
                      <span v-else class="opacity-50">-</span>
                    </td>
                    <td v-if="canReadWeb" class="align-top">
                      <WebTechnologies compact :value="item.web" />
                    </td>
                    <td class="whitespace-nowrap align-top text-xs tabular-nums opacity-75">
                      {{ formatTime(item.last_seen || item.observed_at_ms) }}
                    </td>
                    <td class="whitespace-nowrap align-top text-right">
                      <button
                        type="button"
                        class="btn btn-ghost btn-xs btn-square"
                        :aria-label="expandedEndpointKey === endpointRowKey(item, index) ? tr(&quot;收起详情&quot;) : tr(&quot;展开详情&quot;)"
                        :aria-expanded="expandedEndpointKey === endpointRowKey(item, index)"
                        @click="toggleEndpointExpand(item, index)"
                      >
                        <ChevronUp v-if="expandedEndpointKey === endpointRowKey(item, index)" class="size-4" aria-hidden="true" />
                        <ChevronDown v-else class="size-4" aria-hidden="true" />
                      </button>
                    </td>
                  </tr>
                  <tr v-show="expandedEndpointKey === endpointRowKey(item, index)">
                    <td :colspan="canReadWeb ? 7 : 6" class="border-t border-base-300/60 bg-base-200/60 p-4">
                      <div class="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                        <section class="rounded-lg border border-base-300/60 bg-base-100 p-3">
                          <h4 class="mb-2 text-xs font-semibold opacity-60">{{ tr("HTTP 与连接信息") }}</h4>
                          <dl class="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-xs">
                            <dt class="opacity-60">{{ tr("端点地址") }}</dt>
                            <dd class="min-w-0 break-all font-mono">{{ endpointUrl(item) }}</dd>
                            <template v-if="item.http_host"><dt class="opacity-60">{{ tr("HTTP 主机头") }}</dt><dd class="min-w-0 break-all font-mono">{{ item.http_host }}</dd></template>
                            <template v-if="item.final_url"><dt class="opacity-60">{{ tr("最终跳转") }}</dt><dd class="min-w-0 break-all font-mono">{{ item.final_url }}</dd></template>
                            <template v-if="item.http_status_code"><dt class="opacity-60">{{ tr("HTTP 状态码") }}</dt><dd class="font-mono">{{ item.http_status_code }}</dd></template>
                            <dt class="opacity-60">{{ tr("首次发现") }}</dt><dd class="tabular-nums">{{ formatTime(item.first_seen_ms || item.first_seen) }}</dd>
                            <dt class="opacity-60">{{ tr("最近发现") }}</dt><dd class="tabular-nums">{{ formatTime(item.observed_at_ms || item.last_seen) }}</dd>
                            <template v-if="item.source"><dt class="opacity-60">{{ tr("来源") }}</dt><dd>{{ item.source }}</dd></template>
                            <template v-if="item.scanner_name"><dt class="opacity-60">{{ tr("扫描器") }}</dt><dd>{{ item.scanner_name }}</dd></template>
                            <template v-if="item.task_id"><dt class="opacity-60">{{ tr("任务") }}</dt><dd class="min-w-0 break-all font-mono"><a class="link" :href="`/task/${item.task_id}`">{{ item.task_id }}</a></dd></template>
                          </dl>
                        </section>

                        <section v-if="item.tls_subject || item.tls_issuer || item.tls_version || item.jarm || item.ja3s" class="rounded-lg border border-base-300/60 bg-base-100 p-3">
                          <h4 class="mb-2 text-xs font-semibold opacity-60">{{ tr("TLS 握手与证书") }}</h4>
                          <dl class="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-xs">
                            <template v-if="item.tls_version"><dt class="opacity-60">{{ tr("协议版本") }}</dt><dd class="font-mono">{{ item.tls_version }}</dd></template>
                            <template v-if="item.tls_cipher_suite"><dt class="opacity-60">{{ tr("加密套件") }}</dt><dd class="min-w-0 break-all font-mono">{{ item.tls_cipher_suite }}</dd></template>
                            <template v-if="item.sni"><dt class="opacity-60">SNI</dt><dd class="min-w-0 break-all font-mono">{{ item.sni }}</dd></template>
                            <template v-if="item.tls_subject"><dt class="opacity-60">{{ tr("主体") }}</dt><dd class="min-w-0 break-all font-mono">{{ item.tls_subject }}</dd></template>
                            <template v-if="item.tls_issuer"><dt class="opacity-60">{{ tr("颁发者") }}</dt><dd class="min-w-0 break-all font-mono">{{ item.tls_issuer }}</dd></template>
                            <template v-if="item.tls_not_before"><dt class="opacity-60">{{ tr("有效期起") }}</dt><dd class="tabular-nums">{{ formatTime(item.tls_not_before) }}</dd></template>
                            <template v-if="item.tls_not_after"><dt class="opacity-60">{{ tr("有效期止") }}</dt><dd class="tabular-nums">{{ formatTime(item.tls_not_after) }}</dd></template>
                            <template v-if="item.tls_fingerprint_sha256"><dt class="opacity-60">{{ tr("指纹") }}</dt><dd class="min-w-0 break-all font-mono">{{ item.tls_fingerprint_sha256 }}</dd></template>
                            <template v-if="canReadService && item.jarm"><dt class="opacity-60">JARM</dt><dd class="min-w-0 break-all font-mono">{{ item.jarm }}</dd></template>
                            <template v-if="canReadService && item.ja3s"><dt class="opacity-60">JA3S</dt><dd class="min-w-0 break-all font-mono">{{ item.ja3s }}</dd></template>
                            <template v-if="item.tls_names?.length">
                              <dt class="opacity-60">{{ tr("备用名称") }}</dt>
                              <dd class="flex min-w-0 flex-wrap gap-1">
                                <span v-for="san in item.tls_names.slice(0, 8)" :key="san" class="badge badge-ghost badge-xs font-mono">{{ san }}</span>
                                <span v-if="item.tls_names.length > 8" class="badge badge-ghost badge-xs">+{{ item.tls_names.length - 8 }}</span>
                              </dd>
                            </template>
                          </dl>
                        </section>

                        <section v-if="item.icon_md5 || item.js_name?.length || (canReadService && item.products?.length)" class="rounded-lg border border-base-300/60 bg-base-100 p-3">
                          <h4 class="mb-2 text-xs font-semibold opacity-60">{{ tr("网页资产") }}</h4>
                          <div class="flex items-start gap-3">
                            <img
                              v-if="item.icon_md5"
                              :src="`/api/assets/domain-favicon?icon_md5=${encodeURIComponent(item.icon_md5)}`"
                              alt=""
                              class="size-8 shrink-0 rounded border border-base-300/60 object-contain p-0.5"
                              loading="lazy"
                              @error="$event.target.style.display = 'none'"
                            />
                            <dl class="grid min-w-0 flex-1 grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-xs">
                              <template v-if="item.favicon_meta?.content_type"><dt class="opacity-60">{{ tr("内容类型") }}</dt><dd>{{ item.favicon_meta.content_type }}</dd></template>
                              <template v-if="item.icon_md5"><dt class="opacity-60">icon_md5</dt><dd class="min-w-0 break-all font-mono">{{ item.icon_md5 }}</dd></template>
                              <template v-if="item.js_name?.length">
                                <dt class="opacity-60">JS</dt>
                                <dd class="flex min-w-0 flex-wrap gap-1">
                                  <span v-for="(name, jsIdx) in item.js_name.slice(0, 8)" :key="name" class="badge badge-ghost badge-xs font-mono" :title="item.js_md5?.[jsIdx] || ''">{{ name }}</span>
                                  <span v-if="item.js_name.length > 8" class="badge badge-ghost badge-xs">+{{ item.js_name.length - 8 }}</span>
                                </dd>
                              </template>
                            </dl>
                          </div>
                          <ServiceProducts v-if="canReadService && item.products?.length" class="mt-3" :products="item.products" compact />
                        </section>

                        <section v-if="endpointHeaders(item).length" class="rounded-lg border border-base-300/60 bg-base-100 p-3 md:col-span-2 xl:col-span-3">
                          <h4 class="mb-2 text-xs font-semibold opacity-60">{{ tr("HTTP 响应头") }}</h4>
                          <pre class="max-h-44 overflow-auto whitespace-pre-wrap break-all font-mono text-xs">{{ endpointHeaders(item).join('\n') }}</pre>
                        </section>

                        <section v-if="canReadService && item.banner" class="rounded-lg border border-base-300/60 bg-base-100 p-3 md:col-span-2 xl:col-span-3">
                          <h4 class="mb-2 text-xs font-semibold opacity-60">Banner</h4>
                          <pre class="max-h-44 overflow-auto whitespace-pre-wrap break-all font-mono text-xs">{{ item.banner }}</pre>
                        </section>

                        <section v-if="canReadWeb && ['identified', 'partial'].includes(item.web?.status)" class="col-span-full min-w-0 rounded-lg border border-base-300/60 bg-base-100 p-3">
                          <h4 class="mb-2 text-xs font-semibold opacity-60">{{ tr("技术栈") }}</h4>
                          <WebTechnologies :value="item.web" inline />
                        </section>
                      </div>
                    </td>
                  </tr>
                </template>
              </tbody>
            </table>
          </div>
        </section>

        <section class="rounded-xl border border-base-300 bg-base-100 shadow-sm">
          <div class="flex flex-wrap items-center justify-between gap-3 border-b border-base-300 px-5 py-3.5">
            <div class="flex flex-wrap items-center gap-2">
              <h2 class="font-semibold">{{ tr("DNS 解析记录") }}</h2>
              <span class="badge badge-ghost badge-sm tabular-nums">{{ tr("共") }} {{ filteredDnsRecords.length }} {{ tr("条") }}</span>
            </div>
            <div class="flex flex-wrap items-center gap-2">
              <div v-if="recordTypes.length > 1" class="flex flex-wrap items-center gap-1">
                <button
                  type="button"
                  class="btn btn-xs"
                  :class="selectedRecordType === 'ALL' ? 'btn-neutral' : 'btn-ghost'"
                  @click="selectedRecordType = 'ALL'"
                >
                  {{ tr("全部") }}
                </button>
                <button
                  v-for="entry in recordTypes"
                  :key="entry.type"
                  type="button"
                  class="btn btn-xs font-mono"
                  :class="selectedRecordType === entry.type ? 'btn-neutral' : 'btn-ghost'"
                  @click="selectedRecordType = entry.type"
                >
                  {{ entry.type }}
                  <span class="opacity-65">{{ entry.count }}</span>
                </button>
              </div>
              <label v-if="hasInactiveRecords" class="flex cursor-pointer items-center gap-1.5 text-xs">
                <input v-model="activeRecordsOnly" type="checkbox" class="checkbox checkbox-xs" />
                <span>{{ tr("仅看有效") }}</span>
              </label>
            </div>
          </div>

          <div v-if="filteredDnsRecords.length === 0" class="py-12 text-center text-sm opacity-60">
            {{ tr("暂无匹配的 DNS 解析记录。") }}
          </div>
          <div v-else class="overflow-x-auto">
            <table class="table table-sm w-full">
              <thead>
                <tr>
                  <th class="w-24">{{ tr("类型") }}</th>
                  <th>{{ tr("记录值") }}</th>
                  <th class="w-24">TTL</th>
                  <th class="w-24">{{ tr("状态") }}</th>
                  <th class="w-40">{{ tr("首次发现") }}</th>
                  <th class="w-40">{{ tr("最近发现") }}</th>
                  <th class="w-28">{{ tr("任务") }}</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="(record, idx) in filteredDnsRecords" :key="`${record.record_type}:${record.value}:${idx}`" class="transition-colors hover:bg-base-200/60">
                  <td><span class="badge badge-outline badge-xs font-mono">{{ record.record_type }}</span></td>
                  <td class="group/rec max-w-xl font-mono text-xs">
                    <div class="flex items-center gap-1.5">
                      <a
                        v-if="record.ip"
                        :href="assetUrlForIp(record.ip)"
                        class="link link-hover break-all font-medium"
                      >
                        {{ record.value || record.ip }}
                      </a>
                      <a
                        v-else-if="record.target_domain"
                        :href="assetUrlForDomain(record.target_domain)"
                        class="link link-hover break-all"
                      >
                        {{ record.value || record.target_domain }}
                      </a>
                      <span v-else class="break-all">{{ record.value || '-' }}</span>
                      <button
                        v-if="record.value"
                        type="button"
                        class="inline-flex shrink-0 cursor-pointer items-center justify-center rounded p-0.5 opacity-0 transition-opacity hover:bg-base-300/60 group-hover/rec:opacity-75 focus-visible:opacity-100 hover:!opacity-100"
                        :aria-label="tr(&quot;复制&quot;)"
                        :title="copiedValue === record.value ? tr(&quot;已复制&quot;) : tr(&quot;复制&quot;)"
                        @click="copyText(record.value)"
                      >
                        <Check v-if="copiedValue === record.value" class="size-3 text-success" aria-hidden="true" />
                        <Copy v-else class="size-3" aria-hidden="true" />
                      </button>
                    </div>
                  </td>
                  <td class="font-mono text-xs tabular-nums opacity-75">{{ record.ttl ?? '-' }}</td>
                  <td>
                    <span class="badge badge-xs" :class="record.state === 'active' ? 'badge-success badge-soft' : 'badge-ghost'">
                      {{ record.state === 'active' ? tr("有效") : tr("历史") }}
                    </span>
                  </td>
                  <td class="whitespace-nowrap text-xs tabular-nums opacity-75">{{ formatTime(record.first_seen_at) }}</td>
                  <td class="whitespace-nowrap text-xs tabular-nums opacity-75">{{ formatTime(record.last_seen_at) }}</td>
                  <td class="whitespace-nowrap">
                    <a v-if="record.last_task_id" class="link font-mono text-xs" :href="`/task/${record.last_task_id}`">
                      {{ record.last_task_id.slice(0, 8) }}
                    </a>
                    <span v-else class="text-xs opacity-50">-</span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      </template>

      <WebTechnologyTrademarkNotice v-if="canReadWeb" :endpoints="endpoints" />
    </div>
  </main>
</template>
