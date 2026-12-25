import { tr, i18n } from '../i18n/index.js'
import assert from 'node:assert/strict'
import test from 'node:test'
import vm from 'node:vm'
import { readFileSync } from 'node:fs'
import { computed, ref, watch, nextTick } from 'vue'
import { parse, compileScript } from 'vue/compiler-sfc'
import * as services from '../utils/serviceDetection.js'
import * as targets from '../utils/scanTargets.js'
import { DEFAULT_SCAN_PORTS } from '../utils/scanDefaults.js'

const { descriptor } = parse(readFileSync(new URL('./createscan.vue', import.meta.url), 'utf8'))
const compiled = compileScript(descriptor, { id: 'automatic-service-test' })
const source = compiled.scriptSetupAst.filter(n => n.type === 'ImportDeclaration').reverse()
  .reduce((text, n) => text.slice(0, n.start) + text.slice(n.end), descriptor.scriptSetup.content)

function page(access = null, scanSettings = {}) {
  const requests = []
  const state = localizedVm(`${source}\n;({scanProfile, targetInput, port, scanSettingsLoading,
    targetInputRef, portInputRef, probeServerName, modbusUnitId, requiredServices, selectedUdpServices, selectedTcpServices,
    serviceProbeOptions, previewPlacement, submitTask, hasUnsavedChanges, scannerIds, webContentEnabled,
    udpEnabled, tcpEnabled, skipOpenTcp, independentUdpPorts, udpPort, loadScanSettings})`, {
    ...services, ...targets, DEFAULT_SCAN_PORTS, computed, ref, watch, inject: () => ref(access), useId: () => 'scan-form',
    onMounted: () => {}, useUnsavedChanges: () => {}, console,
    crypto: { randomUUID: () => 'test-id' },
    http: { get: async () => ({ data: { data: scanSettings } }), post: async (url, payload) => {
      requests.push({url, payload: JSON.parse(JSON.stringify(payload))})
      return {status: 200, data: {data: {candidates: []}}}
    } }
  })
  state.scanSettingsLoading.value = false
  if (!access) state.targetInput.value = '192.0.2.1'
  state.targetInputRef.value = state.portInputRef.value = {reportValidity: () => true}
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

test('UDP-only service identification uses its default service ports and existing worker plan', async () => {
  const p = page()
  p.scanProfile.value = 'service_inventory'
  p.tcpEnabled.value = false
  p.udpEnabled.value = true
  p.selectedUdpServices.value = ['dns_udp']
  await nextTick()
  assert.equal(await p.submitTask(), true)
  assert.equal(p.requests[0].payload.scan_profile, 'udp_inventory')
  assert.equal(p.requests[0].payload.port, '53')
  assert.equal(p.requests[0].payload.inventory, undefined)
})

test('UDP preview and creation select every service by default', async () => {
  const p = page()
  p.scanProfile.value = 'udp_inventory'
  await nextTick()
  p.port.value = '53,8443'
  p.probeServerName.value = 'web.example'
  p.modbusUnitId.value = 7
  await p.previewPlacement()
  assert.equal(await p.submitTask(), true)
  assert.equal(p.requests.length, 2)
  for (const {payload} of p.requests) {
    assert.deepEqual(payload.required_services, ['dns_udp', 'enip_udp', 'bacnet', 'ntp', 'stun', 'snmp', 'coap', 'rpcbind_udp', 'sql_browser', 'http3', 'quic', 'dtls', 'tftp', 'nbns', 'sip', 'memcached_udp'])
    assert.equal(payload.port, '53,8443')
    assert.deepEqual(payload.service_probe_options, {server_name: 'web.example'})
  }
})

test('UDP preview and creation send the chosen protocols in display order and reject an empty selection', async () => {
  const p = page()
  p.scanProfile.value = 'udp_inventory'
  await nextTick()
  p.port.value = '123,3478'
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
  assert.deepEqual(Array.from(p.selectedUdpServices.value), ['dns_udp', 'enip_udp', 'bacnet', 'ntp', 'stun', 'snmp', 'coap', 'rpcbind_udp', 'sql_browser', 'http3', 'quic', 'dtls', 'tftp', 'nbns', 'sip', 'memcached_udp'])
})

test('a new user can change scan modes and submit with automatic scanner selection', async () => {
  const p = page({
    role: 2, legacy_user: false, max_priority: 4, profiles: [], scanner_selection_required: false,
  })
  p.targetInput.value = '192.0.2.1'
  p.scanProfile.value = 'udp_inventory'
  await nextTick()
  p.port.value = '53'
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

test('a scoped form with multiple allowed profiles starts at its clean default', () => {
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
  assert.equal(await p.submitTask(), true)
  await nextTick()

  assert.equal(p.requests[0].payload.web_content_enabled, false)
  assert.equal(p.webContentEnabled.value, true)
  assert.equal(p.hasUnsavedChanges.value, false)
})

// Existing business fixtures select Chinese explicitly; locale behavior has its own tests.
function localizedVm(code, context, options) {
  i18n.global.locale.value = 'zh-CN'
  return vm.runInNewContext(code, { tr, ...context }, options)
}
