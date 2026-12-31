import { tr, i18n } from '../i18n/index.js'
import assert from 'node:assert/strict'
import test from 'node:test'
import vm from 'node:vm'
import { readFileSync } from 'node:fs'
import { computed, ref, watch, nextTick } from 'vue'
import { parse, compileScript } from 'vue/compiler-sfc'
import * as services from '../utils/serviceDetection.js'
import * as targets from '../utils/scanTargets.js'
import * as scanProfiles from '../utils/scanProfiles.js'
import { DEFAULT_SCAN_PORTS } from '../utils/scanDefaults.js'

const { descriptor } = parse(readFileSync(new URL('./createscan.vue', import.meta.url), 'utf8'))
const compiled = compileScript(descriptor, { id: 'automatic-service-test' })
const source = compiled.scriptSetupAst.filter(n => n.type === 'ImportDeclaration').reverse()
  .reduce((text, n) => text.slice(0, n.start) + text.slice(n.end), descriptor.scriptSetup.content)

function page(access = null, scanSettings = {}) {
  const requests = []
  const state = localizedVm(`${source}\n;({scanProfile, targetInput, port, scanSettingsLoading,
    targetInputRef, portInputRef, udpPortInputRef, probeServerName, modbusUnitId, requiredServices,
    selectedUdpServices, selectedTcpServices, serviceProbeOptions, previewPlacement, submitTask,
    hasUnsavedChanges, scannerIds, webContentEnabled, udpEnabled, tcpEnabled, skipOpenTcp,
    independentUdpPorts, udpPort, loadScanSettings, customProfiles, availableProfiles,
    scannerSupportsTarget, pipelineSummary, c2ActiveProbe})`, {
    ...services, ...targets, ...scanProfiles, DEFAULT_SCAN_PORTS, computed, ref, watch,
    inject: () => ref(access), useId: () => 'scan-form',
    onMounted: () => {}, useUnsavedChanges: () => {}, console,
    crypto: { randomUUID: () => 'test-id' },
    http: { get: async () => ({ data: { data: scanSettings } }), post: async (url, payload) => {
      requests.push({url, payload: JSON.parse(JSON.stringify(payload))})
      return {status: 200, data: {data: {candidates: []}}}
    } }
  })
  state.scanSettingsLoading.value = false
  if (!access) {
    state.targetInput.value = '192.0.2.1'
    if (!state.scanProfile.value) state.scanProfile.value = 'port_only'
  }
  state.targetInputRef.value = state.portInputRef.value = state.udpPortInputRef.value = {reportValidity: () => true}
  return {...state, requests}
}

test('target ports use automatic task defaults for preview and creation unless overridden', async () => {
  const p = page(null, { defaultScanProfile: 'port_only', defaultScanPorts: ' 443, 8443 ' })
  await p.loadScanSettings()
  await nextTick()
  await p.previewPlacement()
  assert.equal(await p.submitTask(), true)
  assert.equal(p.requests[0].payload.port, '443,8443')
  assert.equal(p.requests[1].payload.port, '443,8443')

  p.targetInput.value = '192.0.2.1'
  p.port.value = '80'
  await p.previewPlacement()
  assert.equal(await p.submitTask(), true)
  assert.equal(p.requests[2].payload.port, '80')
  assert.equal(p.requests[3].payload.port, '80')
})

test('domain follow-up uses automatic task defaults and DNS-only omits the port', async () => {
  const p = page(null, { defaultScanProfile: 'port_only', defaultScanPorts: '443,8443' })
  await p.loadScanSettings()
  p.targetInput.value = 'example.org'
  await nextTick()
  assert.equal(await p.submitTask(), true)
  assert.equal(p.requests[0].url, '/api/task/create-dns')
  assert.equal(p.requests[0].payload.port, '443,8443')

  p.targetInput.value = 'example.org'
  await nextTick()
  p.scanProfile.value = 'dns_records'
  await nextTick()
  assert.equal(await p.submitTask(), true)
  assert.equal(p.requests[1].payload.port, null)
})

test('TCP preview and creation retain automatic identification with advanced parameters', async () => {
  const p = page()
  p.scanProfile.value = 'service_inventory'
  await nextTick()
  p.port.value = '502'
  p.modbusUnitId.value = 7
  p.probeServerName.value = 'probe.internal'
  await p.previewPlacement()
  assert.equal(await p.submitTask(), true)
  assert.equal(p.requests.length, 2)
  for (const {payload} of p.requests) {
    assert.deepEqual(payload.required_services, [])
    assert.deepEqual(payload.service_probe_options, {server_name: 'probe.internal', modbus_unit_id: 7})
  }
})

test('TCP selection limits the automatic strategy without requiring explicit ports', async () => {
  const p = page()
  p.scanProfile.value = 'service_inventory'
  await nextTick()
  p.selectedTcpServices.value = ['ldaps', 'amqp']
  p.probeServerName.value = 'probe.internal'
  await p.previewPlacement()
  assert.equal(await p.submitTask(), true)
  assert.equal(p.requests.length, 2)
  for (const { payload } of p.requests) {
    assert.equal(payload.scan_profile, 'service_inventory')
    assert.deepEqual(payload.required_services, [])
    assert.deepEqual(payload.inventory, { tcp_services: ['ldaps', 'amqp'], udp: null })
    assert.deepEqual(payload.service_probe_options, { server_name: 'probe.internal' })
  }
  assert.equal(p.selectedTcpServices.value.length, services.tcpServiceChoices.length)
})

test('mixed inventory shares target ports by default and can enable an independent override', async () => {
  const p = page(null, { defaultScanProfile: 'service_inventory', defaultScanPorts: '53,443' })
  await p.loadScanSettings()
  p.udpEnabled.value = true
  await nextTick()
  await p.previewPlacement()
  assert.equal(p.requests[0].payload.port, '53,443')
  assert.equal(p.requests[0].payload.inventory.udp.ports, '53,443')

  p.port.value = '80-81'
  p.udpPort.value = '5353'
  await p.previewPlacement()
  assert.equal(p.requests[1].payload.inventory.udp.ports, '80-81')

  p.independentUdpPorts.value = true
  assert.equal(await p.submitTask(), true)
  assert.equal(p.requests[2].payload.port, '80-81')
  assert.equal(p.requests[2].payload.inventory.udp.ports, '5353')
  assert.equal(p.independentUdpPorts.value, false)
})

test('UDP accepts broad shared port ranges and rejects reversed ranges', async () => {
  const p = page()
  p.scanProfile.value = 'service_inventory'
  p.udpEnabled.value = true
  p.port.value = '1-65535'
  await nextTick()
  await p.previewPlacement()
  assert.equal(p.requests.length, 1)
  p.port.value = '53-1'
  await p.previewPlacement()
  assert.equal(await p.submitTask(), false)
  assert.equal(p.requests.length, 1)
})

test('blank independent UDP ports use suggested ports and skip open TCP ports by default', async () => {
  const p = page()
  p.scanProfile.value = 'service_inventory'
  p.udpEnabled.value = true
  p.independentUdpPorts.value = true
  p.selectedUdpServices.value = ['dns_udp', 'quic']
  await nextTick()
  await p.previewPlacement()
  p.skipOpenTcp.value = false
  assert.equal(await p.submitTask(), true)
  const [preview, create] = p.requests.map(request => request.payload)
  assert.deepEqual(preview.inventory, {
    tcp_services: [],
    udp: { ports: '53,853', services: ['dns_udp', 'quic'], skip_open_tcp: true }
  })
  assert.equal(create.inventory.udp.skip_open_tcp, false)
})

test('UDP-only service identification uses its default service ports and preserves TCP ports across switches', async () => {
  const p = page()
  p.scanProfile.value = 'service_inventory'
  p.port.value = '8080'
  p.tcpEnabled.value = false
  p.udpEnabled.value = true
  p.selectedUdpServices.value = ['dns_udp']
  await nextTick()
  assert.equal(p.port.value, '8080')
  assert.equal(await p.submitTask(), true)
  assert.equal(p.requests[0].payload.scan_profile, 'udp_inventory')
  assert.equal(p.requests[0].payload.port, '53')
  assert.equal(p.requests[0].payload.inventory, undefined)
})

test('UDP preview and creation default to all 20 UDP services', async () => {
  const p = page()
  p.scanProfile.value = 'service_inventory'
  p.tcpEnabled.value = false
  p.udpEnabled.value = true
  await nextTick()
  p.udpPort.value = '53,8443'
  p.probeServerName.value = 'web.example'
  p.modbusUnitId.value = 7
  await p.previewPlacement()
  assert.equal(await p.submitTask(), true)
  assert.equal(p.requests.length, 2)
  for (const {payload} of p.requests) {
    assert.equal(payload.required_services.length, 20)
    assert.deepEqual(payload.required_services, services.defaultUdpServiceValues)
    assert.equal(payload.port, '53,8443')
    assert.deepEqual(payload.service_probe_options, {server_name: 'web.example'})
  }
})

test('UDP preview and creation send the chosen protocols in display order and reject an empty selection', async () => {
  const p = page()
  p.scanProfile.value = 'service_inventory'
  p.tcpEnabled.value = false
  p.udpEnabled.value = true
  await nextTick()
  p.udpPort.value = '123,3478'
  p.probeServerName.value = 'web.example'
  p.selectedUdpServices.value = []
  await p.previewPlacement()
  assert.equal(await p.submitTask(), false)
  assert.equal(p.requests.length, 0)

  p.selectedUdpServices.value = ['stun', 'ntp']
  await p.previewPlacement()
  assert.equal(await p.submitTask(), true)
  assert.equal(p.requests.length, 2)
  for (const {payload} of p.requests) {
    assert.deepEqual(payload.required_services, ['ntp', 'stun'])
    assert.equal(payload.port, '123,3478')
    assert.deepEqual(payload.service_probe_options, {})
  }
  assert.deepEqual(Array.from(p.selectedUdpServices.value), services.defaultUdpServiceValues)
})

test('custom scan profiles apply protocol type, TCP/UDP services, and ports cleanly', async () => {
  const customMixed = {
    id: 'web-mixed',
    name: 'Web 混合快扫',
    description: 'HTTP/HTTPS + HTTP/3',
    baseProfile: 'full_scan',
    protocolType: 'both',
    tcpServices: ['http', 'https'],
    udpServices: ['http3', 'quic'],
    ports: '80,443',
    udpPorts: '443,853',
    skipOpenTcp: false,
    webContentEnabled: true
  }
  const p = page(null, {
    defaultScanProfile: 'custom:web-mixed',
    defaultScanPorts: '80,443',
    customProfiles: [customMixed]
  })
  p.targetInput.value = ''
  await p.loadScanSettings()
  await nextTick()
  assert.equal(p.scanProfile.value, 'custom:web-mixed')
  assert.equal(p.hasUnsavedChanges.value, false)
  p.targetInput.value = '192.0.2.1'
  assert.equal(await p.submitTask(), true)
  assert.equal(p.requests[0].payload.scan_profile, 'full_scan')
  assert.equal(p.requests[0].payload.port, '80,443')
  assert.deepEqual(p.requests[0].payload.inventory, {
    tcp_services: ['http', 'https'],
    udp: { ports: '443,853', services: ['http3', 'quic'], skip_open_tcp: false }
  })
})

test('scanner capability filter verifies explicit TCP services', async () => {
  const p = page()
  p.scanProfile.value = 'service_inventory'
  p.selectedTcpServices.value = ['http', 'nats']
  await nextTick()
  const modern = {
    supports_ipv4: true, ipv4_ready: true,
    scan_capabilities: { profiles: ['service_inventory'], plan_versions: [1, 3, 4], service_protocols: ['nats'], max_service_probes: 41 }
  }
  const legacy = {
    supports_ipv4: true, ipv4_ready: true,
    scan_capabilities: { profiles: ['service_inventory'], plan_versions: [1, 3, 4], service_protocols: [], max_service_probes: 38 }
  }
  assert.equal(p.scannerSupportsTarget(modern), true)
  assert.equal(p.scannerSupportsTarget(legacy), false)
})

test('a new user can change scan modes and submit with automatic scanner selection', async () => {
  const p = page({
    role: 2, legacy_user: false, max_priority: 4, profiles: [], scanner_selection_required: false,
  })
  p.targetInput.value = '192.0.2.1'
  p.scanProfile.value = 'service_inventory'
  p.tcpEnabled.value = false
  p.udpEnabled.value = true
  await nextTick()
  p.udpPort.value = '53'
  assert.equal(await p.submitTask(), true)
  assert.equal(p.requests[0].payload.scan_profile, 'udp_inventory')
  assert.equal(p.requests[0].payload.dispatch_mode, 'automatic')
  assert.deepEqual(p.requests[0].payload.scanner_ids, [])
})

test('a scoped form starts clean and clears its dirty flag after a successful submission', async () => {
  const p = page({
    role: 2, legacy_user: false, max_priority: 1, profiles: ['port_only'],
  })
  assert.equal(p.scanProfile.value, 'port_only')
  assert.equal(p.hasUnsavedChanges.value, false)

  p.targetInput.value = '192.0.2.1'
  await nextTick()
  p.port.value = '80'
  p.scannerIds.value = ['permitted-scanner']
  assert.equal(p.hasUnsavedChanges.value, true)

  assert.equal(await p.submitTask(), true)
  await nextTick()
  assert.equal(p.requests[0].payload.scan_profile, 'port_only')
  assert.equal(p.scanProfile.value, 'port_only')
  assert.equal(p.hasUnsavedChanges.value, false)
})

test('a scoped form with UDP-only permission exposes udp_inventory cleanly', () => {
  const p = page({
    role: 2, legacy_user: false, max_priority: 1, profiles: ['udp_inventory', 'vulnerability_scan'],
  })
  assert.equal(p.scanProfile.value, 'udp_inventory')
  assert.equal(p.hasUnsavedChanges.value, false)
})

test('changing web enrichment marks the form dirty and submission restores its default', async () => {
  const p = page({
    role: 2, legacy_user: false, max_priority: 1, profiles: ['service_inventory'],
  })
  p.webContentEnabled.value = false
  assert.equal(p.hasUnsavedChanges.value, true)

  p.targetInput.value = '192.0.2.1'
  await nextTick()
  p.port.value = '443'
  p.scannerIds.value = ['permitted-scanner']
  assert.equal(p.hasUnsavedChanges.value, true)

  assert.equal(await p.submitTask(), true)
  await nextTick()

  assert.equal(p.requests[0].payload.web_content_enabled, false)
  assert.equal(p.webContentEnabled.value, true)
  assert.equal(p.hasUnsavedChanges.value, false)
})

test('domain_probe submits web_content_enabled and resets profile when switching back to IP', async () => {
  const p = page(null, { defaultScanProfile: 'service_inventory', defaultScanPorts: '80,443' })
  await p.loadScanSettings()
  p.targetInput.value = 'example.org'
  await nextTick()
  p.scanProfile.value = 'domain_probe'
  await nextTick()

  assert.ok(p.pipelineSummary.value.scanner.some(step => step.includes('网页抓取')))
  p.webContentEnabled.value = false
  await nextTick()
  assert.equal(p.pipelineSummary.value.scanner.some(step => step.includes('网页抓取')), false)

  assert.equal(await p.submitTask(), true)
  assert.equal(p.requests[0].url, '/api/task/create-dns')
  assert.equal(p.requests[0].payload.scan_profile, 'domain_probe')
  assert.equal(p.requests[0].payload.port, null)
  assert.equal(p.requests[0].payload.web_content_enabled, false)

  // Switching target from domain back to IP resets domain_probe to default profile
  p.targetInput.value = 'example.org'
  await nextTick()
  p.scanProfile.value = 'domain_probe'
  await nextTick()
  p.targetInput.value = '192.0.2.1'
  await nextTick()
  assert.equal(p.scanProfile.value, 'service_inventory')
})

test('scannerSupportsTarget defensively allows scanners when plan_versions is absent', async () => {
  const p = page()
  p.scanProfile.value = 'service_inventory'
  p.udpEnabled.value = true
  await nextTick()
  const olderBackend = {
    supports_ipv4: true, ipv4_ready: true,
    scan_capabilities: {
      profiles: ['service_inventory'],
      service_protocols: services.defaultUdpServiceValues,
      max_service_probes: 41
    }
  }
  const missingV4 = {
    supports_ipv4: true, ipv4_ready: true,
    scan_capabilities: {
      profiles: ['service_inventory'],
      plan_versions: [1, 3],
      service_protocols: services.defaultUdpServiceValues,
      max_service_probes: 41
    }
  }
  assert.equal(p.scannerSupportsTarget(olderBackend), true)
  assert.equal(p.scannerSupportsTarget(missingV4), false)

  // Also test TCP-limited inventory (plan_version 3) when plan_versions is absent vs missing 3
  p.udpEnabled.value = false
  p.selectedTcpServices.value = ['http']
  await nextTick()
  const missingV3 = {
    supports_ipv4: true, ipv4_ready: true,
    scan_capabilities: { profiles: ['service_inventory'], plan_versions: [1, 2] }
  }
  assert.equal(p.scannerSupportsTarget(olderBackend), true)
  assert.equal(p.scannerSupportsTarget(missingV3), false)
})

test('switching from a custom profile to a built-in profile or another custom profile resets leaked state', async () => {
  const customWithPorts = {
    id: 'custom-a',
    name: 'Custom A',
    baseProfile: 'service_inventory',
    protocolType: 'both',
    tcpServices: ['http'],
    udpServices: ['dns_udp'],
    ports: '8080',
    udpPorts: '5353',
    skipOpenTcp: false,
    webContentEnabled: false
  }
  const customNoPorts = {
    id: 'custom-b',
    name: 'Custom B',
    baseProfile: 'service_inventory',
    protocolType: 'tcp',
    tcpServices: [],
    udpServices: [],
    ports: '',
    udpPorts: '',
    skipOpenTcp: true,
    webContentEnabled: true
  }
  const p = page(null, {
    defaultScanProfile: 'port_only',
    defaultScanPorts: '80,443',
    customProfiles: [customWithPorts, customNoPorts]
  })
  await p.loadScanSettings()
  p.scanProfile.value = 'custom:custom-a'
  await nextTick()
  assert.equal(p.port.value, '8080')
  assert.equal(p.udpPort.value, '5353')
  assert.equal(p.udpEnabled.value, true)
  assert.equal(p.skipOpenTcp.value, false)
  assert.equal(p.webContentEnabled.value, false)
  assert.equal(p.independentUdpPorts.value, true)

  // Switching to custom profile with empty ports clears previous ports
  p.scanProfile.value = 'custom:custom-b'
  await nextTick()
  assert.equal(p.port.value, '')
  assert.equal(p.udpPort.value, '')
  assert.equal(p.udpEnabled.value, false)

  // Switching back to custom-a then to built-in resets all custom state
  p.scanProfile.value = 'custom:custom-a'
  await nextTick()
  p.scanProfile.value = 'service_inventory'
  await nextTick()
  assert.equal(p.port.value, '')
  assert.equal(p.udpPort.value, '')
  assert.equal(p.tcpEnabled.value, true)
  assert.equal(p.udpEnabled.value, false)
  assert.equal(p.skipOpenTcp.value, true)
  assert.equal(p.webContentEnabled.value, true)
  assert.equal(p.independentUdpPorts.value, false)
  assert.equal(p.selectedTcpServices.value.length, services.tcpServiceChoices.length)
  assert.equal(p.selectedUdpServices.value.length, services.defaultUdpServiceValues.length)
})

test('C2 active probe defaults to enabled and unchecking sends explicit opt-out', async () => {
  const p = page()
  p.scanProfile.value = 'service_inventory'
  await nextTick()
  assert.equal(p.c2ActiveProbe.value, true)
  assert.deepEqual(p.serviceProbeOptions.value, {})
  assert.equal(p.selectedUdpServices.value.length, 20)

  p.c2ActiveProbe.value = false
  await nextTick()
  assert.deepEqual(p.serviceProbeOptions.value, { c2_active_probe: false })
  assert.equal(await p.submitTask(), true)
  assert.deepEqual(p.requests[0].payload.service_probe_options, { c2_active_probe: false })
  assert.equal(p.c2ActiveProbe.value, true)
})

// Existing business fixtures select Chinese explicitly; locale behavior has its own tests.
function localizedVm(code, context, options) {
  i18n.global.locale.value = 'zh-CN'
  return vm.runInNewContext(code, { tr, ...context }, options)
}
