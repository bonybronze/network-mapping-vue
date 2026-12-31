<script setup>
import HelpTooltip from '@/components/HelpTooltip.vue'
import ServiceProtocolPicker from '@/components/ServiceProtocolPicker.vue'
import { tr } from '../i18n/index.js'

import { computed, inject, onMounted, ref, watch, useId } from 'vue'
import AppAlert from '@/components/AppAlert.vue'
import ConfirmDialog from '@/components/ConfirmDialog.vue'
import { useUnsavedChanges } from '@/composables/useUnsavedChanges'
import http from '@/utils/http'
import { DEFAULT_SCAN_PORTS } from '@/utils/scanDefaults'
import { parseScanTargets, targetTypeLabel } from '@/utils/scanTargets'
import {
  BUILTIN_DEFAULTABLE_PROFILES,
  DNS_ONLY_PROFILE,
  DOMAIN_PROBE_PROFILE,
  UDP_ONLY_PROFILE,
  buildPipelineSummary,
  customProfileId,
  customProfileValue,
  isCustomProfileValue,
  protocolTypeLabel
} from '@/utils/scanProfiles'
import {
  automaticProbeOptions,
  defaultUdpServiceValues,
  supportsC2ActiveProbe,
  supportsRequiredServices,
  supportsTcpServices,
  tcpServiceChoices,
  udpServices
} from '@/utils/serviceDetection'
import { routingLocation, routingReason } from '@/utils/scanRouting'

const access = inject('access')
const scoped = computed(() => access?.value?.role === 2 && !access.value.legacy_user)
const formFieldId = useId()
const advancedOptions = ref(null)
const tcpServiceOptions = ref(null)
const udpServiceOptions = ref(null)

function openAdvancedOptions() {
  if (advancedOptions.value) advancedOptions.value.open = true
}
const LEGACY_DRAFT_KEY = 'createscan_draft'

const customProfiles = ref([])
const activeCustomProfile = computed(() => {
  if (!isCustomProfileValue(scanProfile.value)) return null
  const id = customProfileId(scanProfile.value)
  return customProfiles.value.find(item => item.id === id) || null
})

// Built-in options for the mode selector.
// P1-1 (方案 A): normal users select UDP via 传输协议 under 服务识别 / 全部,
// avoiding a duplicate top-level UDP option; scoped users who ONLY have
// `udp_inventory` (without `service_inventory`) still see UDP_ONLY_PROFILE.
const showStandaloneUdpOption = computed(() => (
  scoped.value
  && access.value.profiles?.includes('udp_inventory')
  && !access.value.profiles?.includes('service_inventory')
))

const builtinProfiles = computed(() => {
  const list = [...BUILTIN_DEFAULTABLE_PROFILES, DOMAIN_PROBE_PROFILE, DNS_ONLY_PROFILE]
  if (showStandaloneUdpOption.value) {
    list.unshift(UDP_ONLY_PROFILE)
  }
  return list
})

const targetInput = ref('')
const targetTouched = ref(false)
// P1-2: keep TCP/shared ports and UDP-only ports separated so switching modes
// never wipes user-entered port values.
const port = ref('')
const defaultScanPorts = ref('')
const portPattern = String.raw`^((6553[0-5]|655[0-2]\d|65[0-4]\d{2}|6[0-4]\d{3}|[1-5]\d{4}|[1-9]\d{0,3})(-(6553[0-5]|655[0-2]\d|65[0-4]\d{2}|6[0-4]\d{3}|[1-5]\d{4}|[1-9]\d{0,3}))?)(,((6553[0-5]|655[0-2]\d|65[0-4]\d{2}|6[0-4]\d{3}|[1-5]\d{4}|[1-9]\d{0,3})(-(6553[0-5]|655[0-2]\d|65[0-4]\d{2}|6[0-4]\d{3}|[1-5]\d{4}|[1-9]\d{0,3}))?))*$`
const initialPriority = computed(() => scoped.value ? Math.min(1, access.value.max_priority) : 1)
const level = ref(initialPriority.value)
const remark = ref('')
const alerts = ref([])
const submitting = ref(false)
const scannerSelectionRequired = computed(() => scoped.value && access.value.scanner_selection_required !== false)
const defaultDispatch = computed(() => scannerSelectionRequired.value ? 'selected' : 'automatic')
const dispatchMode = ref(defaultDispatch.value)
const scannerIds = ref([])
const scanners = ref([])
const scannersLoading = ref(false)
const placement = ref(null)
const placementLoading = ref(false)
let placementRequest = 0

// Default UDP selection includes all supported UDP protocols.
const defaultUdpServices = [...defaultUdpServiceValues]
const selectedUdpServices = ref([...defaultUdpServices])
const defaultTcpServices = tcpServiceChoices.map(service => service.value)
const selectedTcpServices = ref([...defaultTcpServices])
const tcpEnabled = ref(true)
const udpEnabled = ref(false)
const skipOpenTcp = ref(true)
const independentUdpPorts = ref(false)
const udpPort = ref('')
const udpPortInputRef = ref(null)

const scanProfile = ref('')
const webContentEnabled = ref(true)
const dnsResolverMode = ref('system')
const dnsResolvers = ref([])
const dnsResolverPresets = ref([])
const selectedDnsResolverIds = ref([])
const defaultScanProfile = ref('port_only')
const scanSettingsLoading = ref(true)

const targetValidation = computed(() => parseScanTargets(targetInput.value))
const targetType = computed(() => targetValidation.value.valid ? targetValidation.value.type : null)
const isDnsTask = computed(() => targetType.value === 'domain')
const targetValidationVisible = computed(() => targetTouched.value || targetInput.value.trim() !== '')
const targetSummary = computed(() => {
  const result = targetValidation.value
  if (!result.valid) return result.message
  const separator = {
    get comma() { return tr("逗号分隔") },
    get newline() { return tr("换行分隔") },
    get single() { return tr("单个目标") }
  }[result.separator]
  return tr("已识别 {0}，共 {1} 个目标，{2}", [targetTypeLabel(result.type), result.targets.length, separator])
})

const resolvedBaseProfile = computed(() => (
  activeCustomProfile.value ? activeCustomProfile.value.baseProfile : scanProfile.value
))

const supportsTransportChoice = computed(() => (
  ['service_inventory', 'full_scan'].includes(resolvedBaseProfile.value) && !isDnsTask.value
))
const maySelectUdp = computed(() => (
  !scoped.value || !access.value.profiles?.length || access.value.profiles.includes('udp_inventory')
))
const mayDisableTcp = computed(() => resolvedBaseProfile.value === 'service_inventory')
const hasUdp = computed(() => resolvedBaseProfile.value === 'udp_inventory'
  || (supportsTransportChoice.value && maySelectUdp.value && udpEnabled.value))
const hasTcp = computed(() => resolvedBaseProfile.value !== 'udp_inventory'
  && (!supportsTransportChoice.value || !mayDisableTcp.value || tcpEnabled.value))
const udpOnly = computed(() => hasUdp.value && !hasTcp.value)
const mixedTransports = computed(() => hasTcp.value && hasUdp.value)
const targetPorts = computed(() => port.value.trim() || defaultScanPorts.value)
const effectiveScanProfile = computed(() => udpOnly.value ? 'udp_inventory' : resolvedBaseProfile.value)
const udpSelections = computed(() => udpServices.filter(service => selectedUdpServices.value.includes(service.value)))
const suggestedUdpPorts = computed(() => [...new Set(udpSelections.value.map(service => service.port))].join(','))
const effectiveUdpPorts = computed(() => {
  if (udpOnly.value) return udpPort.value.trim() || suggestedUdpPorts.value
  if (independentUdpPorts.value) return udpPort.value.trim() || suggestedUdpPorts.value
  return targetPorts.value || DEFAULT_SCAN_PORTS
})
const requiredServices = computed(() => hasUdp.value ? udpSelections.value.map(service => service.value) : [])
const limitedTcpServices = computed(() => supportsTransportChoice.value && hasTcp.value
  && selectedTcpServices.value.length !== defaultTcpServices.length)
const inventory = computed(() => {
  if (!supportsTransportChoice.value || !hasTcp.value || (!hasUdp.value && !limitedTcpServices.value)) return undefined
  return {
    tcp_services: limitedTcpServices.value ? selectedTcpServices.value : [],
    udp: hasUdp.value ? { ports: effectiveUdpPorts.value, services: requiredServices.value, skip_open_tcp: skipOpenTcp.value } : null
  }
})
const effectivePort = computed(() => udpOnly.value ? effectiveUdpPorts.value : targetPorts.value)
const udpTls = computed(() => hasUdp.value && udpSelections.value.some(service => service.tls))

const probeServerName = ref('')
const dohPath = ref('/dns-query')
const probeCaPem = ref('')
const modbusUnitId = ref(1)
const s7Tsap = ref(258)
const mqttVersion = ref(4)
const c2ActiveProbe = ref(true)
const serviceProbeOptions = computed(() => {
  if (isDnsTask.value) return {}
  const tls = { serverName: probeServerName.value, caPem: probeCaPem.value }
  if (udpOnly.value) return udpTls.value ? automaticProbeOptions('udp_inventory', tls) : {}
  return automaticProbeOptions(resolvedBaseProfile.value, {
    ...tls, dohPath: dohPath.value, modbusUnitId: modbusUnitId.value,
    s7Tsap: s7Tsap.value, mqttVersion: mqttVersion.value, c2ActiveProbe: c2ActiveProbe.value
  })
})

const availableProfiles = computed(() => builtinProfiles.value.filter(profile => {
  if (!scoped.value) return isDnsTask.value ? !profile.ipOnly : !profile.domainOnly
  return (!access.value.profiles?.length || access.value.profiles.includes(profile.value))
    && (isDnsTask.value ? ['dns_records', 'domain_probe'].includes(profile.value) : !profile.domainOnly)
}))

const availableCustomProfiles = computed(() => {
  if (isDnsTask.value) return []
  return customProfiles.value.filter(item => {
    if (!scoped.value || !access.value.profiles?.length) return true
    const allowed = access.value.profiles
    if (item.protocolType === 'udp') return allowed.includes('udp_inventory')
    if (item.protocolType === 'both') return allowed.includes(item.baseProfile) && allowed.includes('udp_inventory')
    return allowed.includes(item.baseProfile)
  })
})

const effectiveDefaultProfile = computed(() => {
  if (scoped.value) return availableProfiles.value[0]?.value ?? ''
  return defaultScanProfile.value
})

function applyCustomProfileConfig(item) {
  if (!item) return
  if (item.protocolType === 'udp') {
    tcpEnabled.value = false
    udpEnabled.value = true
  } else if (item.protocolType === 'both') {
    tcpEnabled.value = true
    udpEnabled.value = true
  } else {
    tcpEnabled.value = true
    udpEnabled.value = false
  }
  selectedTcpServices.value = item.tcpServices?.length ? [...item.tcpServices] : [...defaultTcpServices]
  selectedUdpServices.value = item.udpServices?.length ? [...item.udpServices] : [...defaultUdpServices]
  skipOpenTcp.value = item.skipOpenTcp !== false
  webContentEnabled.value = item.webContentEnabled !== false
  if (item.protocolType === 'udp') {
    port.value = ''
    udpPort.value = item.ports || ''
    independentUdpPorts.value = false
  } else {
    port.value = item.ports || ''
    if (item.protocolType === 'both' && item.udpPorts) {
      independentUdpPorts.value = true
      udpPort.value = item.udpPorts
    } else {
      independentUdpPorts.value = false
      udpPort.value = ''
    }
  }
}

if (scoped.value) {
  scanProfile.value = effectiveDefaultProfile.value
}

watch(availableProfiles, profiles => {
  if (scoped.value && !isCustomProfileValue(scanProfile.value) && !profiles.some(profile => profile.value === scanProfile.value)) {
    scanProfile.value = effectiveDefaultProfile.value
  }
})

watch(scanProfile, (value, prev) => {
  if (isCustomProfileValue(value)) {
    applyCustomProfileConfig(customProfiles.value.find(item => item.id === customProfileId(value)))
    return
  }
  if (isCustomProfileValue(prev)) {
    tcpEnabled.value = true
    udpEnabled.value = false
    selectedTcpServices.value = [...defaultTcpServices]
    selectedUdpServices.value = [...defaultUdpServices]
    skipOpenTcp.value = true
    webContentEnabled.value = true
    independentUdpPorts.value = false
    port.value = ''
    udpPort.value = ''
  }
  if (value === 'full_scan' && !tcpEnabled.value) {
    tcpEnabled.value = true
  }
})

const selectedScanProfile = computed(() => {
  if (activeCustomProfile.value) {
    const item = activeCustomProfile.value
    return {
      value: customProfileValue(item.id),
      title: item.name,
      description: item.description || tr('自定义模式 · {0}', [protocolTypeLabel(item.protocolType)])
    }
  }
  return builtinProfiles.value.find(profile => profile.value === scanProfile.value)
})

const selectedScanProfileDescription = computed(() => (
  isDnsTask.value && selectedScanProfile.value?.domainDescription
    ? selectedScanProfile.value.domainDescription
    : selectedScanProfile.value?.description || ''
))

const scanRequiresPort = computed(() => resolvedBaseProfile.value !== 'dns_records')
const webContentOverride = computed(() => (
  resolvedBaseProfile.value === 'domain_probe'
    || (hasTcp.value && ['service_inventory', 'vulnerability_scan', 'full_scan'].includes(resolvedBaseProfile.value))
    ? webContentEnabled.value
    : undefined
))

const pipelineSummary = computed(() => {
  if (!scanProfile.value) return { scanner: [], derived: [] }
  return buildPipelineSummary({
    isDnsTask: isDnsTask.value,
    profile: effectiveScanProfile.value,
    hasTcp: hasTcp.value,
    hasUdp: hasUdp.value,
    tcpSelectedCount: selectedTcpServices.value.length,
    tcpTotalCount: defaultTcpServices.length,
    udpSelectedCount: udpSelections.value.length,
    webContentEnabled: webContentOverride.value === true,
    dnsResolverCount: isDnsTask.value && dnsResolverMode.value !== 'system' ? selectedDnsResolvers.value.length : 0
  })
})

const selectedDnsResolvers = computed(() => {
  if (dnsResolverMode.value === 'preset') {
    const selected = new Set(selectedDnsResolverIds.value)
    return dnsResolverPresets.value.filter(resolver => selected.has(resolver.id))
  }
  return dnsResolverMode.value === 'specified' ? dnsResolvers.value : []
})

const dispatchModeSummary = computed(() => {
  if (dispatchMode.value === 'selected') {
    return scannerIds.value.length > 0 ? tr("已指定 {0} 台扫描器", [scannerIds.value.length]) : tr("指定扫描器")
  }
  if (dispatchMode.value === 'all') return tr("全部扫描器")
  return tr("自动分配")
})

const targetAddressFamily = computed(() => {
  if (targetType.value === 'ipv4') return 'ipv4'
  if (targetType.value === 'ipv6') return 'ipv6'
  if (targetType.value === 'domain') return 'ipv4'
  return null
})

function scannerSupportsProfile(scanner) {
  const requiredProfile = isDnsTask.value ? 'dns_records' : effectiveScanProfile.value
  const profiles = scanner.scan_capabilities?.profiles
  if (!Array.isArray(profiles) || !profiles.includes(requiredProfile)) return false
  const planVersions = scanner.scan_capabilities?.plan_versions
  if (Array.isArray(planVersions)) {
    if (hasUdp.value) return planVersions.includes(4)
    if (inventory.value) return planVersions.includes(3)
  }
  return true
}

function scannerSupportsTarget(scanner) {
  if (!scannerSupportsProfile(scanner) || !supportsRequiredServices(scanner, requiredServices.value)) return false
  if (limitedTcpServices.value && !supportsTcpServices(scanner, selectedTcpServices.value)) return false
  if (isDnsTask.value
    && dnsResolverMode.value !== 'system'
    && scanner.scan_capabilities?.explicit_dns_resolvers !== true) return false
  if (isDnsTask.value
    && selectedDnsResolvers.value.some((resolver) => resolver.ip?.includes(':'))
    && !(scanner.supports_ipv6 === true && scanner.ipv6_ready === true)) return false
  if (targetAddressFamily.value === 'ipv6') {
    return scanner.supports_ipv6 === true && scanner.ipv6_ready === true
  }
  if (targetAddressFamily.value === 'ipv4') {
    return scanner.supports_ipv4 === true && scanner.ipv4_ready === true
  }
  return targetAddressFamily.value !== 'mixed'
}

watch([targetAddressFamily, scanProfile, dnsResolverMode, selectedDnsResolvers, requiredServices, selectedTcpServices, serviceProbeOptions, effectiveScanProfile, inventory, effectivePort], () => {
  const compatibleIds = new Set(scanners.value.filter(scannerSupportsTarget).map((item) => item.scanner_id))
  scannerIds.value = scannerIds.value.filter((id) => compatibleIds.has(id))
})

watch(targetType, (value) => {
  if (scoped.value) return
  if (value === 'domain') {
    if (scanProfile.value === 'udp_inventory' || isCustomProfileValue(scanProfile.value)) {
      scanProfile.value = isCustomProfileValue(defaultScanProfile.value) ? 'port_only' : defaultScanProfile.value
    }
  }
  if (value !== 'domain' && ['dns_records', 'domain_probe'].includes(scanProfile.value)) {
    scanProfile.value = defaultScanProfile.value
  }
})

const c2UnsupportedScannerCount = computed(() => {
  if (!c2ActiveProbe.value || !hasTcp.value) return 0
  const pool = dispatchMode.value === 'selected'
    ? scanners.value.filter((s) => scannerIds.value.includes(s.scanner_id))
    : scanners.value.filter(scannerSupportsTarget)
  return pool.filter((s) => !supportsC2ActiveProbe(s)).length
})

const targetInputRef = ref(null)
const portInputRef = ref(null)
const hasUnsavedChanges = computed(() => {
  const custom = activeCustomProfile.value
  const baselineTcpEnabled = custom ? custom.protocolType !== 'udp' : true
  const baselineUdpEnabled = custom ? custom.protocolType !== 'tcp' : false
  const baselineTcpList = custom?.tcpServices?.length ? custom.tcpServices : defaultTcpServices
  const baselineUdpList = custom?.udpServices?.length ? custom.udpServices : defaultUdpServices
  const baselineSkipOpen = custom ? custom.skipOpenTcp !== false : true
  const baselineWebContent = custom ? custom.webContentEnabled !== false : true
  const baselinePort = custom && custom.protocolType !== 'udp' ? (custom.ports || '') : ''
  const baselineUdpPort = custom ? (custom.protocolType === 'udp' ? (custom.ports || '') : (custom.udpPorts || '')) : ''
  const baselineIndepUdp = Boolean(custom && custom.protocolType === 'both' && custom.udpPorts)

  return (
    targetInput.value.trim() !== ''
    || port.value.trim() !== baselinePort
    || (udpOnly.value ? udpPort.value.trim() !== baselineUdpPort : (mixedTransports.value && (independentUdpPorts.value !== baselineIndepUdp || udpPort.value.trim() !== baselineUdpPort)))
    || level.value !== initialPriority.value
    || remark.value.trim() !== ''
    || dispatchMode.value !== defaultDispatch.value
    || scannerIds.value.length > 0
    || Object.keys(serviceProbeOptions.value).length > 0
    || (supportsTransportChoice.value && (
      tcpEnabled.value !== baselineTcpEnabled
      || udpEnabled.value !== baselineUdpEnabled
      || selectedTcpServices.value.length !== baselineTcpList.length
      || baselineTcpList.some(service => !selectedTcpServices.value.includes(service))
    ))
    || skipOpenTcp.value !== baselineSkipOpen
    || (hasUdp.value && (
      selectedUdpServices.value.length !== baselineUdpList.length
      || baselineUdpList.some(service => !selectedUdpServices.value.includes(service))
    ))
    || (scanProfile.value !== '' && scanProfile.value !== effectiveDefaultProfile.value)
    || (webContentOverride.value !== undefined && webContentEnabled.value !== baselineWebContent)
    || dnsResolverMode.value !== 'system'
    || dnsResolvers.value.length > 0
    || selectedDnsResolverIds.value.length > 0
  )
})

function addDnsResolver() {
  if (dnsResolvers.value.length >= 8) return
  const index = dnsResolvers.value.length + 1
  dnsResolvers.value.push({ id: `dns-${index}`, label: tr("DNS 服务器 {0}", [index]), ip: '', port: 53, transport: 'udp' })
}

function removeDnsResolver(index) {
  dnsResolvers.value.splice(index, 1)
}

function resetForm() {
  if (advancedOptions.value) advancedOptions.value.open = false
  targetInput.value = ''
  targetTouched.value = false
  port.value = ''
  level.value = initialPriority.value
  remark.value = ''
  dispatchMode.value = defaultDispatch.value
  scannerIds.value = []
  probeServerName.value = ''
  dohPath.value = '/dns-query'
  probeCaPem.value = ''
  modbusUnitId.value = 1
  s7Tsap.value = 258
  mqttVersion.value = 4
  c2ActiveProbe.value = true
  selectedUdpServices.value = [...defaultUdpServices]
  selectedTcpServices.value = [...defaultTcpServices]
  tcpEnabled.value = true
  udpEnabled.value = false
  skipOpenTcp.value = true
  independentUdpPorts.value = false
  udpPort.value = ''
  webContentEnabled.value = true
  dnsResolverMode.value = 'system'
  dnsResolvers.value = []
  selectedDnsResolverIds.value = []
  scanProfile.value = effectiveDefaultProfile.value
  if (isCustomProfileValue(scanProfile.value)) {
    applyCustomProfileConfig(customProfiles.value.find(item => item.id === customProfileId(scanProfile.value)))
  }
}

async function loadScanSettings() {
  try {
    const response = await http.get('/api/config/scan')
    const {
      defaultScanProfile: profile,
      defaultScanPorts: ports,
      customProfiles: incomingCustom
    } = response.data?.data || {}
    if (typeof ports === 'string') defaultScanPorts.value = ports.trim().replace(/\s*([,-])\s*/g, '$1')
    customProfiles.value = Array.isArray(incomingCustom) ? incomingCustom : []
    if (!scoped.value) {
      const validBuiltin = BUILTIN_DEFAULTABLE_PROFILES.some(item => item.value === profile)
      const validCustom = isCustomProfileValue(profile)
        && customProfiles.value.some(item => item.id === customProfileId(profile))
      const resolved = (validBuiltin || validCustom) ? profile : 'port_only'
      defaultScanProfile.value = resolved
      scanProfile.value = resolved
      if (validCustom) {
        applyCustomProfileConfig(customProfiles.value.find(item => item.id === customProfileId(resolved)))
      }
    }
  } catch (error) {
    console.error('load scan settings failed', error)
    if (!scoped.value && !scanProfile.value) scanProfile.value = defaultScanProfile.value
    showAlert('warning', tr("无法读取扫描默认设置"), tr("仍可手动填写目标端口。"), 7000)
  } finally {
    scanSettingsLoading.value = false
  }
}

async function loadScanners() {
  scannersLoading.value = true
  try {
    const response = await http.get('/api/scanner/list')
    const data = response.data?.data
    if (!Array.isArray(data)) throw new Error('invalid scanner list')
    scanners.value = data.filter((item) => item.is_enable === true)
    const validIds = new Set(scanners.value.map((item) => item.scanner_id))
    scannerIds.value = scannerIds.value.filter((id) => validIds.has(id))
  } catch (error) {
    console.error('load scanners failed', error)
    showAlert('error', tr("扫描器列表加载失败"), tr("指定扫描器暂不可用，请稍后刷新。"), 7000)
  } finally {
    scannersLoading.value = false
  }
}

async function loadDnsResolverPresets() {
  try {
    const response = await http.get('/api/dns/resolvers')
    dnsResolverPresets.value = Array.isArray(response.data?.data) ? response.data.data : []
  } catch (error) {
    console.error('load DNS resolver presets failed', error)
    dnsResolverPresets.value = []
  }
}

onMounted(() => {
  localStorage.removeItem(LEGACY_DRAFT_KEY)
  loadScanners()
  loadScanSettings()
  if (!scoped.value) loadDnsResolverPresets()
})

function closeAlertById(id) {
  alerts.value = alerts.value.filter((alert) => alert.id !== id)
}

function showAlert(type, title, description = '', timeout = 5000) {
  alerts.value.unshift({
    id: crypto.randomUUID(),
    type,
    title,
    description,
    timeout
  })
}

const udpPortsValid = computed(() => {
  if (!hasUdp.value) return true
  const expression = effectiveUdpPorts.value
  return new RegExp(portPattern).test(expression) && expression.split(',').every(range => {
    const [first, last = first] = range.split('-').map(Number)
    return first <= last
  })
})

watch([targetInput, port, udpPort, scanProfile, dnsResolverMode, selectedDnsResolvers, requiredServices, selectedTcpServices, serviceProbeOptions, effectiveScanProfile, inventory, effectivePort], () => {
  placement.value = null
  placementRequest++
})

function validateInventory() {
  if (!hasTcp.value && !hasUdp.value) {
    showAlert('warning', tr("请至少启用一种传输协议"))
    return false
  }
  if (supportsTransportChoice.value && hasTcp.value && selectedTcpServices.value.length === 0) {
    openAdvancedOptions()
    if (tcpServiceOptions.value) tcpServiceOptions.value.open = true
    showAlert('warning', tr("请至少选择一种 TCP 服务"))
    return false
  }
  if (hasUdp.value && requiredServices.value.length === 0) {
    openAdvancedOptions()
    if (udpServiceOptions.value) udpServiceOptions.value.open = true
    showAlert('warning', tr("请至少选择一种 UDP 协议"))
    return false
  }
  if (!udpPortsValid.value) {
    const input = (udpOnly.value || (mixedTransports.value && independentUdpPorts.value)) ? udpPortInputRef : portInputRef
    input.value?.reportValidity()
    showAlert('warning', tr("请输入正确的端口"))
    return false
  }
  return true
}

async function previewPlacement() {
  if (!validateInventory()) return
  const targets = targetValidation.value
  if (!targets.valid || targets.targets.length > 100) {
    showAlert('warning', tr("请先填写有效目标"), tr("分配预览支持最多 100 个明确目标。"))
    return
  }
  const request = ++placementRequest
  placementLoading.value = true
  try {
    const response = await http.post('/api/task/placement-preview', {
      targets: targets.targets,
      scan_profile: isDnsTask.value ? 'dns_records' : effectiveScanProfile.value,
      port: isDnsTask.value ? (port.value.trim() || '53') : (effectivePort.value || DEFAULT_SCAN_PORTS),
      required_services: udpOnly.value ? requiredServices.value : [],
      inventory: inventory.value,
      service_probe_options: serviceProbeOptions.value,
      dns_resolvers: isDnsTask.value ? selectedDnsResolvers.value : []
    })
    if (request === placementRequest) placement.value = response.data?.data || null
  } catch (error) {
    if (request === placementRequest) {
      showAlert('warning', tr("分配预览暂不可用"), error.response?.data?.message || tr("请稍后重试。"))
    }
  } finally {
    placementLoading.value = false
  }
}

async function submitTask() {
  if (submitting.value) return false
  if (scanSettingsLoading.value || !scanProfile.value) return false
  targetTouched.value = true
  if (!targetInputRef.value?.reportValidity()) return false
  const validatedTargets = targetValidation.value
  if (!validatedTargets.valid) {
    showAlert('warning', tr("目标格式不正确"), validatedTargets.message)
    return false
  }
  if (!isDnsTask.value && ['dns_records', 'domain_probe'].includes(resolvedBaseProfile.value)) {
    showAlert('warning', tr("当前模式不可用"), tr("该模式只能用于域名目标。"))
    return false
  }
  if (!validateInventory()) return false
  if (scanRequiresPort.value && !udpOnly.value && port.value && !portInputRef.value?.reportValidity()) return false
  if (dispatchMode.value === 'selected' && scannerIds.value.length === 0) {
    openAdvancedOptions()
    showAlert('warning', tr("请选择扫描器"), tr("指定扫描器模式至少需要选择一台扫描器。"))
    return false
  }

  try {
    submitting.value = true
    const submittingDnsTask = validatedTargets.type === 'domain'
    if (isDnsTask.value && dnsResolverMode.value !== 'system') {
      const taskResolvers = selectedDnsResolvers.value
      if (taskResolvers.length === 0) {
        openAdvancedOptions()
        showAlert('warning', tr("请添加 DNS 服务器"), tr("指定 DNS 服务器模式至少需要添加一台服务器。"))
        return false
      }
      if (taskResolvers.length > 8) {
        openAdvancedOptions()
        showAlert('warning', tr("DNS 服务器过多"), tr("单次任务最多可选择 8 台 DNS 服务器。"))
        return false
      }
      const resolverIds = new Set()
      for (const resolver of taskResolvers) {
        const id = resolver.id.trim()
        const ip = resolver.ip.trim()
        if (!/^[A-Za-z0-9_-]{1,64}$/.test(id) || !resolver.label.trim() || !ip || !['udp', 'tcp'].includes(resolver.transport)) {
          openAdvancedOptions()
          showAlert('warning', tr("DNS 服务器配置无效"), tr("请填写 ID、名称、IP 地址和 UDP 或 TCP 传输协议。"))
          return false
        }
        if (resolverIds.has(id.toLowerCase())) {
          openAdvancedOptions()
          showAlert('warning', tr("DNS 服务器 ID 重复"), tr("每台 DNS 服务器需要唯一 ID。"))
          return false
        }
        resolverIds.add(id.toLowerCase())
      }
    }
    const payload = submittingDnsTask
      ? {
          domains: validatedTargets.targets,
          level: Number(level.value),
          remark: remark.value.trim() ? remark.value.trim() : null,
          scan_profile: resolvedBaseProfile.value,
          dispatch_mode: dispatchMode.value,
          scanner_ids: dispatchMode.value === 'selected' ? scannerIds.value : [],
          port: resolvedBaseProfile.value === 'domain_probe'
            ? (port.value.trim() || null)
            : (scanRequiresPort.value ? (effectivePort.value || null) : null),
          dns_resolvers: dnsResolverMode.value !== 'system'
            ? selectedDnsResolvers.value.map((item) => ({
                id: item.id.trim(), label: item.label.trim(), ip: item.ip.trim(),
                port: Number(item.port) || 53, transport: item.transport
              }))
            : [],
          web_content_enabled: webContentOverride.value
        }
      : {
          required_services: udpOnly.value ? requiredServices.value : [],
          inventory: inventory.value,
          service_probe_options: serviceProbeOptions.value,
          web_content_enabled: webContentOverride.value,
          ip: validatedTargets.targets.join(','),
          port: effectivePort.value,
          level: Number(level.value),
          remark: remark.value.trim() ? remark.value.trim() : null,
          dispatch_mode: dispatchMode.value,
          scanner_ids: dispatchMode.value === 'selected' ? scannerIds.value : [],
          scan_profile: effectiveScanProfile.value,
        }

    const response = await http.post(submittingDnsTask ? '/api/task/create-dns' : '/api/task/create', payload, {
      headers: {
        'Content-Type': 'application/json',
      },
    })

    if (response.status === 200) {
      resetForm()
      showAlert('success', submittingDnsTask ? tr("创建 DNS 任务成功") : tr("创建扫描任务成功"), response.data?.data?.task_ids?.length > 1 ? tr("已按地域拆分为 {0} 个独立任务。", [response.data.data.task_ids.length]) : tr("任务已提交到扫描队列。"), 5000)
      return true
    } else {
      showAlert('error', tr("创建扫描失败"), tr("服务器未接受本次创建请求。"), 7000)
      return false
    }
  } catch (error) {
    console.error('create scan task failed', error)
    const message = error?.response?.data?.message
    showAlert(
      'error',
      tr("创建扫描失败"),
      typeof message === 'string' && message.trim()
        ? message
        : tr("请检查网络连接或服务器运行状态。"),
      7000
    )
    return false
  } finally {
    submitting.value = false
  }
}

const confirmDialog = ref(null)
useUnsavedChanges(hasUnsavedChanges, submitTask, confirmDialog)
</script>

<template>
  <ConfirmDialog ref="confirmDialog" />
  <div class="pointer-events-none fixed right-4 top-20 z-50 flex w-[calc(100vw-2rem)] flex-col items-end gap-2 sm:w-auto">
    <AppAlert
      v-for="alert in alerts"
      :key="alert.id"
      class="pointer-events-auto"
      :type="alert.type"
      :title="alert.title"
      :description="alert.description"
      :timeout="alert.timeout"
      @close="closeAlertById(alert.id)"
    />
  </div>

  <div class="page-shell">
    <h1 class="page-title mb-4">{{ tr("创建任务") }}</h1>
    <div class="card bg-base-100 card-border border-base-300 w-full p-5">
      <div class="grid grid-cols-1 gap-4">
        <fieldset class="fieldset min-w-0 w-full">
          <legend class="fieldset-legend"><label for="create_task_targets" class="input_items_required">{{ tr("扫描目标") }}</label></legend>
          <textarea
            id="create_task_targets"
            ref="targetInputRef"
            v-model="targetInput"
            class="textarea w-full min-h-32"
            :class="targetValidationVisible && !targetValidation.valid ? 'textarea-error' : ''"
            required
            spellcheck="false"
            :placeholder="tr(&quot;输入 IPv4/CIDR、IPv6/CIDR 或域名；多个目标使用逗号或换行分隔&quot;)"
            :aria-invalid="targetValidationVisible && !targetValidation.valid"
            aria-describedby="create_task_targets_help"
            @blur="targetTouched = true"
          ></textarea>
          <span
            id="create_task_targets_help"
            class="label text-wrap text-xs"
            :class="targetValidationVisible && !targetValidation.valid ? 'text-error' : 'text-base-content/60'"
          >
            {{ targetValidationVisible
              ? targetSummary
              : tr("逗号和换行均可作为分隔符，但一次只能使用一种；域名至少包含一个点，标签限 63 字节、总长限 253 字节。") }}
          </span>
        </fieldset>

        <fieldset class="fieldset min-w-0 w-full" :disabled="scanSettingsLoading">
          <legend class="fieldset-legend"><label :for="`${formFieldId}-mode`"><HelpTooltip :content="tr('决定执行端口发现、服务识别、漏洞扫描或仅 DNS 查询。')">{{ tr("扫描模式") }}</HelpTooltip></label></legend>
          <select :id="`${formFieldId}-mode`" v-model="scanProfile" class="select w-full" :aria-describedby="`${formFieldId}-mode-help`">
            <option v-if="!scanProfile" value="" disabled>{{ scanSettingsLoading ? tr("正在读取系统默认模式...") : tr("未选择") }}</option>
            <optgroup :label="tr('标准模式')">
              <option v-for="profile in availableProfiles" :key="profile.value" :value="profile.value" :disabled="profile.domainOnly && !isDnsTask">
                {{ profile.title }}{{ profile.domainOnly && !isDnsTask ? ` · ${tr("仅域名目标可选")}` : '' }}
              </option>
            </optgroup>
            <optgroup v-if="availableCustomProfiles.length > 0" :label="tr('自定义模式')">
              <option v-for="item in availableCustomProfiles" :key="item.id" :value="customProfileValue(item.id)">
                {{ item.name }} · {{ protocolTypeLabel(item.protocolType) }}
              </option>
            </optgroup>
          </select>
          <p :id="`${formFieldId}-mode-help`" class="text-xs text-base-content/60">
            {{ scanSettingsLoading ? tr("正在读取系统默认模式...") : selectedScanProfileDescription }}
          </p>
        </fieldset>

        <fieldset v-if="supportsTransportChoice" class="fieldset">
          <legend class="fieldset-legend">{{ tr("传输协议") }}</legend>
          <div class="flex flex-wrap gap-4">
            <label class="label cursor-pointer gap-2">
              <input v-model="tcpEnabled" type="checkbox" class="checkbox checkbox-sm" :disabled="!mayDisableTcp" />
              <span>TCP</span>
            </label>
            <label v-if="maySelectUdp" class="label cursor-pointer gap-2">
              <input v-model="udpEnabled" type="checkbox" class="checkbox checkbox-sm" />
              <span>UDP</span>
            </label>
          </div>
        </fieldset>

        <fieldset v-if="scanRequiresPort && !udpOnly" class="fieldset min-w-0 w-full">
          <legend class="fieldset-legend"><label for="create_task_port">{{ resolvedBaseProfile === 'domain_probe' ? tr("直连探测端口（可选）") : (isDnsTask ? tr("解析 IP 的目标端口") : tr("目标端口")) }}</label></legend>
          <input
            id="create_task_port"
            ref="portInputRef"
            v-model="port"
            class="task_input_items peer w-full"
            type="text"
            :placeholder="resolvedBaseProfile === 'domain_probe' ? '80,443,8080,8443' : (defaultScanPorts || DEFAULT_SCAN_PORTS)"
            :pattern="portPattern"
          />
          <p v-if="resolvedBaseProfile === 'domain_probe'" class="text-xs text-base-content/60">{{ tr("留空将按默认分层策略探测常见 Web 端口与解析 IP 已知开放端口。") }}</p>
          <p v-else-if="defaultScanPorts" class="text-xs text-base-content/60">{{ tr("留空使用系统自动任务的默认端口。") }}</p>
          <div class="max-h-0 overflow-hidden opacity-0 transition-all duration-200 ease-in-out peer-[&:not(:placeholder-shown):invalid]:mt-1 peer-[&:not(:placeholder-shown):invalid]:max-h-10 peer-[&:not(:placeholder-shown):invalid]:opacity-100 text-error text-xs"> {{ tr("请输入正确的端口") }} </div>
        </fieldset>

        <fieldset v-if="scanRequiresPort && udpOnly" class="fieldset min-w-0 w-full">
          <legend class="fieldset-legend"><label for="create_task_udp_only_port">{{ tr("UDP 目标端口") }}</label></legend>
          <input
            id="create_task_udp_only_port"
            ref="udpPortInputRef"
            v-model="udpPort"
            class="task_input_items peer w-full"
            type="text"
            :placeholder="suggestedUdpPorts"
            :pattern="portPattern"
          />
          <p class="text-xs text-base-content/60">{{ tr("留空使用所选 UDP 服务的常用端口。") }}</p>
          <div class="max-h-0 overflow-hidden opacity-0 transition-all duration-200 ease-in-out peer-[&:not(:placeholder-shown):invalid]:mt-1 peer-[&:not(:placeholder-shown):invalid]:max-h-10 peer-[&:not(:placeholder-shown):invalid]:opacity-100 text-error text-xs"> {{ tr("请输入正确的端口") }} </div>
        </fieldset>

        <div v-if="mixedTransports" class="space-y-2">
          <label class="label cursor-pointer justify-start gap-2">
            <input v-model="independentUdpPorts" type="checkbox" class="checkbox checkbox-sm" />
            <span>{{ tr("使用独立 UDP 端口") }}</span>
          </label>
          <fieldset v-if="independentUdpPorts" class="fieldset min-w-0">
            <legend class="fieldset-legend"><label for="create_task_udp_port">{{ tr("UDP 端口") }}</label></legend>
            <input id="create_task_udp_port" ref="udpPortInputRef" v-model="udpPort" class="input w-full" :placeholder="suggestedUdpPorts" :pattern="portPattern" />
            <p class="text-xs text-base-content/60">{{ tr("留空使用所选 UDP 服务的常用端口。") }}</p>
          </fieldset>
          <p v-else class="text-xs text-base-content/60">{{ tr("TCP 和 UDP 共用上方的目标端口。") }}</p>
        </div>

        <details ref="advancedOptions" class="create-task-accordion collapse collapse-arrow rounded-lg bg-base-200/40">
          <summary class="collapse-title min-h-0 py-3 pr-12">
            <span class="block font-medium">{{ tr("高级选项") }}</span>
            <span class="mt-0.5 block text-xs text-base-content/60">{{ tr("执行扫描器") }} · {{ dispatchModeSummary }}</span>
          </summary>
          <div class="collapse-content space-y-4">
            <fieldset v-if="hasUdp || resolvedBaseProfile === 'domain_probe' || (hasTcp && ['service_inventory', 'vulnerability_scan', 'full_scan'].includes(resolvedBaseProfile))" class="fieldset rounded-lg bg-base-200/50 p-3 space-y-2">
              <legend class="fieldset-legend"><HelpTooltip :content="tr('控制服务探测使用的协议及参数；仅对支持的扫描模式生效。')">{{ tr("服务识别参数") }}</HelpTooltip></legend>
              <details v-if="hasTcp && supportsTransportChoice" ref="tcpServiceOptions" class="collapse collapse-arrow rounded-lg bg-base-100">
                <summary class="collapse-title min-h-0 py-3 text-sm font-medium">
                  {{ tr("指定 TCP 协议（可选）") }}
                  <span class="badge badge-ghost badge-xs ml-2">{{ tr("已选 {0}/{1}", [selectedTcpServices.length, defaultTcpServices.length]) }}</span>
                </summary>
                <div class="collapse-content">
                  <ServiceProtocolPicker
                    v-model="selectedTcpServices"
                    :items="tcpServiceChoices"
                    :default-values="defaultTcpServices"
                    :hint="tr('全选时按节点策略自动识别。部分勾选时仅尝试所选服务的探测。')"
                  />
                </div>
              </details>
              <details v-if="hasUdp" ref="udpServiceOptions" class="collapse collapse-arrow rounded-lg bg-base-100">
                <summary class="collapse-title min-h-0 py-3 text-sm font-medium">
                  {{ tr("指定 UDP 协议（可选）") }}
                  <span class="badge badge-ghost badge-xs ml-2">{{ tr("已选 {0}/{1}", [selectedUdpServices.length, udpServices.length]) }}</span>
                </summary>
                <div class="collapse-content">
                  <ServiceProtocolPicker
                    v-model="selectedUdpServices"
                    :items="udpServices"
                    :default-values="defaultUdpServices"
                    :show-port="true"
                    :hint="tr('默认全选全部 {0} 种 UDP 协议，可按需取消勾选。', [udpServices.length])"
                  />
                </div>
              </details>
              <template v-if="hasTcp && hasUdp">
                <label class="label mt-2 cursor-pointer justify-start gap-2 whitespace-normal">
                  <input v-model="skipOpenTcp" type="checkbox" class="checkbox checkbox-sm" />
                  <span class="text-sm">{{ tr("TCP 已开放时跳过同端口 UDP") }}</span>
                </label>
                <p class="text-xs text-base-content/60">{{ tr("同一地址的 TCP 和 UDP 可以同时开放。关闭此选项可分别识别两者。") }}</p>
              </template>
              <template v-if="webContentOverride !== undefined">
                <label class="label mt-2 cursor-pointer justify-start gap-2">
                  <input v-model="webContentEnabled" type="checkbox" class="checkbox checkbox-sm" />
                  <span class="text-sm">{{ tr("抓取网页内容（favicon / JS / 正文）") }}</span>
                </label>
                <p class="text-xs opacity-60">{{ tr("默认开启，并发异步抓取；支持 icon_md5、js_name、js_md5 搜索与图标展示。关闭后本任务不产生网页资产数据。") }}</p>
              </template>
              <details v-if="!isDnsTask && resolvedBaseProfile !== 'domain_probe' && (udpTls || hasTcp)" class="collapse collapse-arrow rounded-lg bg-base-100">
                <summary class="collapse-title min-h-0 py-3 text-sm font-medium">{{ tr("高级识别参数（可选）") }}</summary>
                <div class="collapse-content">
                  <div class="grid gap-3 sm:grid-cols-2">
                    <label class="fieldset"><span class="label"><HelpTooltip :content="tr('TLS 握手时使用的服务名，用于证书校验；连接仍固定到目标 IP。')">{{ tr("TLS 服务名 / SNI（可选）") }}</HelpTooltip></span><input v-model="probeServerName" class="input input-sm w-full" maxlength="253" placeholder="dns.example.com" /><span class="text-xs opacity-60">{{ tr("用于证书校验，连接固定到目标 IP。") }}</span></label>
                    <label v-if="hasTcp" class="fieldset"><span class="label"><HelpTooltip :content="tr('DNS over HTTPS 服务的请求路径，通常为 /dns-query。')">{{ tr("DoH 路径") }}</HelpTooltip></span><input v-model="dohPath" class="input input-sm w-full" maxlength="256" placeholder="/dns-query" /></label>
                    <label class="fieldset sm:col-span-2"><span class="label"><HelpTooltip :content="tr('额外信任的公开 CA 证书，使用 PEM 格式；无需提交私钥。')">{{ tr("额外受信 CA（PEM，可选）") }}</HelpTooltip></span><textarea v-model="probeCaPem" class="textarea w-full font-mono text-xs" maxlength="65536" placeholder="-----BEGIN CERTIFICATE-----"></textarea><span class="text-xs opacity-60">{{ tr("仅接受公开 CA 证书；默认验证证书，不提交客户端私钥。") }}</span></label>
                  </div>
                  <div v-if="hasTcp" class="grid gap-3 sm:grid-cols-3">
                    <label class="fieldset"><span class="label"><HelpTooltip :content="tr('Modbus 请求中的设备单元标识符，范围 0–255。')">Modbus Unit ID</HelpTooltip></span><input v-model.number="modbusUnitId" type="number" min="0" max="255" class="input input-sm w-full" /></label>
                    <label class="fieldset"><span class="label"><HelpTooltip :content="tr('S7 连接使用的目标传输服务访问点。默认 258 对应 0x0102。')">{{ tr("S7 TSAP（十进制）") }}</HelpTooltip></span><input v-model.number="s7Tsap" type="number" min="0" max="65535" class="input input-sm w-full" /><span class="text-xs opacity-60">{{ tr("默认 258（0x0102），不枚举机架或插槽。") }}</span></label>
                    <label class="fieldset"><span class="label">{{ tr("MQTT 协议版本") }}</span><select v-model.number="mqttVersion" class="select select-sm w-full"><option :value="4">3.1.1</option><option :value="5">5.0</option></select></label>
                  </div>
                  <div v-if="hasTcp" class="mt-3">
                    <label class="label cursor-pointer justify-start gap-2">
                      <input v-model="c2ActiveProbe" type="checkbox" class="checkbox checkbox-sm" />
                      <span class="text-sm">{{ tr("启用 C2 专项主动探测（只读）") }}</span>
                    </label>
                    <p class="text-xs opacity-60">{{ tr("默认开启；仅对命中前置 TLS/HTTP 特征的端点执行最小只读 C2 探测，取消勾选后本任务将关闭 C2 专项探测。") }}</p>
                    <p v-if="c2UnsupportedScannerCount > 0" class="mt-1 text-xs text-warning">{{ tr("当前有 {0} 台兼容扫描器尚未上报 C2 专项探测能力，分配到这些节点时将跳过 C2 专项阶段。", [c2UnsupportedScannerCount]) }}</p>
                  </div>
                  <p v-if="udpTls" class="text-xs opacity-60">{{ tr("HTTP/3、QUIC 和 DTLS 通过握手确认服务。证书签发给域名时请填写 TLS 服务名。") }}</p>
                  <p v-else-if="hasTcp" class="text-xs opacity-60">{{ tr("参数用于相应协议的自动识别，不限制协议范围。工业探测仅进行最小握手或设备标识查询，不读取过程数据或执行控制写入。") }}</p>
                </div>
              </details>
            </fieldset>
            <div v-if="isDnsTask" class="mt-3 rounded-lg bg-base-200/50 p-3 text-sm">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p class="font-medium">{{ tr("解析服务器") }}</p>
                  <p class="mt-1 text-xs text-base-content/60">{{ tr("指定多台服务器后，将对同一域名记录进行逐台对比。") }}</p>
                </div>
                <select v-model="dnsResolverMode" class="select select-sm w-full sm:w-auto">
                  <option value="system">{{ tr("使用扫描器系统 DNS") }}</option>
                  <option v-if="!scoped && dnsResolverPresets.length" value="preset">{{ tr("选择常用 DNS 服务器") }}</option>
                  <option v-if="!scoped" value="specified">{{ tr("临时指定 DNS 服务器") }}</option>
                </select>
              </div>
              <div v-if="dnsResolverMode === 'preset'" class="mt-3 grid gap-2 sm:grid-cols-2">
                <label v-for="resolver in dnsResolverPresets" :key="resolver.id" class="label cursor-pointer justify-start gap-3 rounded-lg border border-base-300 bg-base-100 px-3">
                  <input v-model="selectedDnsResolverIds" type="checkbox" class="checkbox checkbox-sm" :value="resolver.id" :disabled="!selectedDnsResolverIds.includes(resolver.id) && selectedDnsResolverIds.length >= 8" />
                  <span><span class="block font-medium">{{ resolver.label }}</span><span class="text-xs opacity-60">{{ resolver.ip }}:{{ resolver.port }}/{{ resolver.transport }}</span></span>
                </label>
              </div>
              <div v-if="dnsResolverMode === 'specified'" class="mt-3 space-y-2">
                <div v-for="(resolver, index) in dnsResolvers" :key="index" class="grid gap-2 rounded-lg border border-base-300 bg-base-100 p-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.3fr)_6rem_6rem_auto]">
                  <input v-model="resolver.id" class="input input-sm w-full" maxlength="64" :placeholder="tr(&quot;ID，如 dns-1&quot;)" />
                  <input v-model="resolver.label" class="input input-sm w-full" maxlength="128" :placeholder="tr(&quot;名称&quot;)" />
                  <input v-model="resolver.ip" class="input input-sm w-full" :placeholder="tr(&quot;IP 地址&quot;)" />
                  <input v-model.number="resolver.port" class="input input-sm w-full" type="number" min="1" max="65535" :aria-label="tr(&quot;DNS 端口&quot;)" />
                  <select v-model="resolver.transport" class="select select-sm w-full" :aria-label="tr(&quot;DNS 传输协议&quot;)"><option value="udp">UDP</option><option value="tcp">TCP</option></select>
                  <button type="button" class="btn btn-ghost btn-sm text-error" @click="removeDnsResolver(index)">{{ tr("删除") }}</button>
                </div>
                <button type="button" class="btn btn-outline btn-sm" :disabled="dnsResolvers.length >= 8" @click="addDnsResolver">{{ tr("添加 DNS 服务器") }}</button>
              </div>
            </div>
            <fieldset class="fieldset min-w-0">
              <legend class="fieldset-legend">{{ tr("执行扫描器") }}</legend>
              <p v-if="isDnsTask" class="mb-2 text-xs text-base-content/60"> {{ tr("所选扫描器执行域名 DNS 阶段；解析地址生成的 IP 子任务继续按地址族和扫描能力调度。") }} </p>
              <div class="grid gap-2 md:grid-cols-3">
                <label class="flex cursor-pointer items-start gap-2 rounded-lg bg-base-200/50 p-3">
                  <input v-model="dispatchMode" class="radio radio-sm mt-0.5" type="radio" value="automatic" :disabled="scoped" />
                  <span><span class="block font-medium">{{ tr("自动分配") }}</span><span class="text-xs opacity-60">{{ tr("按地域、能力和历史反馈分配") }}</span></span>
                </label>
                <label class="flex cursor-pointer items-start gap-2 rounded-lg bg-base-200/50 p-3">
                  <input v-model="dispatchMode" class="radio radio-sm mt-0.5" type="radio" value="selected" />
                  <span><span class="block font-medium">{{ tr("指定扫描器") }}</span><span class="text-xs opacity-60">{{ tr("选择一台或多台分别执行") }}</span></span>
                </label>
                <label class="flex cursor-pointer items-start gap-2 rounded-lg bg-base-200/50 p-3">
                  <input v-model="dispatchMode" class="radio radio-sm mt-0.5" type="radio" value="all" :disabled="scoped" />
                  <span><span class="block font-medium">{{ tr("全部扫描器") }}</span><span class="text-xs opacity-60">{{ tr("所有已启用扫描器各执行一次，离线设备上线后执行") }}</span></span>
                </label>
              </div>
              <div v-if="dispatchMode === 'automatic'" class="mt-3 space-y-2">
                <button type="button" class="btn btn-outline btn-sm" :disabled="placementLoading || !targetValidation.valid" @click="previewPlacement"><span v-if="placementLoading" class="loading loading-spinner loading-xs"></span>{{ tr("预览扫描器分配") }}</button>
                <div v-if="placement" class="rounded-lg bg-base-200/50 p-3 text-sm">
                  <p>{{ tr("目标地域：") }}{{ routingLocation(placement.target_geo) }}</p>
                  <p v-if="!placement.enabled" class="mt-1 opacity-70">{{ tr("智能分配已关闭，任务由兼容扫描器领取。") }}</p>
                  <p v-else-if="!placement.preferred_scanner_id" class="mt-1 opacity-70">{{ tr("当前暂无空闲兼容节点，任务提交后排队等待。") }}</p>
                  <div v-for="candidate in placement.candidates.slice(0, 5)" :key="candidate.scanner_id" class="mt-2 flex flex-wrap gap-2">
                    <span class="font-medium">{{ candidate.name }}</span><span v-if="candidate.scanner_id === placement.preferred_scanner_id && placement.enabled" class="badge badge-sm badge-success">{{ tr("推荐") }}</span>
                    <span class="opacity-70">{{ routingLocation(candidate.geo) }} · {{ candidate.reasons.map(routingReason).join('、') }}</span>
                  </div>
                  <p class="mt-2 text-xs opacity-60">{{ tr("预览基于当前状态，实际领取时重新校验。") }}</p>
                </div>
              </div>
              <div v-if="dispatchMode === 'selected'" class="mt-3 rounded-lg border border-base-300 p-3">
                <div v-if="scannersLoading" class="flex items-center gap-2 text-sm opacity-70"><span class="loading loading-spinner loading-xs"></span>{{ tr("加载扫描器...") }}</div>
                <div v-else-if="scanners.length === 0" class="text-sm opacity-70">{{ tr("暂无已启用扫描器") }}</div>
                <div v-else class="grid gap-2 md:grid-cols-2">
                  <label v-for="scanner in scanners" :key="scanner.scanner_id" class="flex items-center gap-3 rounded-lg bg-base-200/50 px-3 py-2" :class="scannerSupportsTarget(scanner) ? 'cursor-pointer' : 'cursor-not-allowed opacity-50'">
                    <input v-model="scannerIds" class="checkbox checkbox-sm" type="checkbox" :value="scanner.scanner_id" :disabled="!scannerSupportsTarget(scanner)" />
                    <span class="min-w-0">
                      <span class="block truncate text-sm font-medium">{{ scanner.name || tr("未命名扫描器") }}</span>
                      <span class="block truncate text-xs opacity-60">{{ scanner.location || tr("未设置位置") }} · {{ scanner.is_online ? tr("在线") : tr("离线") }} · IPv4 {{ scanner.ipv4_ready ? tr("可用") : tr("不可用") }} / IPv6 {{ scanner.ipv6_ready ? tr("可用") : tr("不可用") }} · {{ scannerSupportsProfile(scanner) ? (isDnsTask ? tr("支持 DNS 阶段") : tr("支持当前模式")) : (isDnsTask ? tr("不支持 DNS 阶段") : tr("不支持当前模式")) }}</span>
                    </span>
                  </label>
                </div>
              </div>
            </fieldset>
            <fieldset class="fieldset min-w-0 w-full">
              <legend class="fieldset-legend"><label :for="`${formFieldId}-2`">{{ tr("优先级") }}</label></legend>
              <select :id="`${formFieldId}-2`" v-model.number="level" class="select w-full">
                <option v-if="!scoped || access.max_priority >= 1" value="1">{{ tr("低级") }}</option>
                <option value="0">{{ tr("最低（与系统自动生成扫描任务级别一致）") }}</option>
                <option v-if="!scoped || access.max_priority >= 2" value="2">{{ tr("中级") }}</option>
                <option v-if="!scoped || access.max_priority >= 3" value="3">{{ tr("高级") }}</option>
                <option v-if="!scoped || access.max_priority >= 4" value="4">{{ tr("紧急") }}</option>
              </select>
            </fieldset>

            <fieldset class="fieldset min-w-0 w-full">
              <legend class="fieldset-legend"><label for="create_task_remark" class="text-base-content/60">{{ tr("备注") }}</label></legend>
              <textarea
                id="create_task_remark"
                v-model="remark"
                class="textarea w-full"
                :placeholder="tr(&quot;备注，最长不超过 200 个字符&quot;)"
                maxlength="200"
              ></textarea>
            </fieldset>
          </div>
        </details>

        <div v-if="pipelineSummary.scanner.length > 0" class="rounded-lg border border-base-300/80 bg-base-200/40 px-3.5 py-2.5 text-xs">
          <div class="flex flex-wrap items-center gap-1.5">
            <span class="font-medium opacity-75">{{ tr("执行流程：") }}</span>
            <template v-for="(step, idx) in pipelineSummary.scanner" :key="idx">
              <span v-if="idx > 0" class="opacity-40">→</span>
              <span class="badge badge-ghost badge-xs">{{ step }}</span>
            </template>
          </div>
          <p v-if="pipelineSummary.derived.length > 0" class="mt-1 opacity-60">
            {{ pipelineSummary.derived.join(' · ') }}
          </p>
        </div>
      </div>

      <div class="flex justify-end mt-3">
        <button id="task_submit" class="btn rounded-lg btn-neutral w-full md:w-auto" :disabled="submitting || scanSettingsLoading || !scanProfile" @click="submitTask">
          {{ submitting ? tr("提交中...") : tr("提交") }}
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.task_input_items,
.textarea,
.select {
  text-align: left;
}

.task_input_items::placeholder,
.textarea::placeholder {
  text-align: left;
}

.create-task-accordion {
  transition: background-color 200ms ease;
}

.create-task-accordion[open] {
  background-color: var(--color-base-200);
}

.create-task-accordion > summary {
  transition: background-color 200ms ease;
}

.create-task-accordion > summary:hover {
  background-color: color-mix(in oklab, var(--color-base-content) 5%, transparent);
}

</style>
