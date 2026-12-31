export const tcpInventoryServices = [
  { value: 'ldap', label: 'LDAP', port: 389, category: 'network' },
  { value: 'ldaps', label: 'LDAPS', port: 636, tls: true, category: 'network' },
  { value: 'amqp', label: 'AMQP', port: 5672, category: 'messaging' },
  { value: 'amqps', label: 'AMQPS', port: 5671, tls: true, category: 'messaging' },
  { value: 'mssql', label: 'SQL Server (TDS)', port: 1433, category: 'database' },
  { value: 'rpcbind', label: 'RPCbind', port: 111, category: 'network' },
  { value: 'elasticsearch_transport', label: 'Elasticsearch-compatible Transport', port: 9300, tls: true, category: 'database' },
  { value: 'nats', label: 'NATS', port: 4222, category: 'messaging' },
  { value: 'socks5', label: 'SOCKS5', port: 1080, category: 'web' },
  { value: 'rtsp', label: 'RTSP', port: 554, category: 'web' },
  { value: 'kafka', label: 'Kafka', port: 9092, category: 'messaging' },
  { value: 'cassandra', label: 'Cassandra (CQL)', port: 9042, category: 'database' },
  { value: 'clickhouse_native', label: 'ClickHouse Native', port: 9000, category: 'database' },
  { value: 'rsync', label: 'Rsync', port: 873, category: 'remote' },
  { value: 'zookeeper', label: 'ZooKeeper', port: 2181, category: 'messaging' },
  { value: 'oracle_tns', label: 'Oracle TNS', port: 1521, category: 'database' },
  { value: 'kerberos', label: 'Kerberos', port: 88, category: 'network' },
  { value: 'pptp', label: 'PPTP', port: 1723, category: 'network' },
  { value: 'iec104', label: 'IEC 104', port: 2404, category: 'industrial' }
]

export const nativeServices = [
  { value: 'dns', label: 'DNS TCP', port: 53, category: 'network' },
  { value: 'vnc', label: 'VNC', port: 5900, category: 'remote' },
  { value: 'dot', label: 'DoT', port: 853, tls: true, category: 'network' },
  { value: 'doh', label: 'DoH', port: 443, tls: true, category: 'web' },
  { value: 'modbus', label: 'Modbus TCP', port: 502, category: 'industrial' },
  { value: 'enip', label: 'EtherNet/IP TCP', port: 44818, category: 'industrial' },
  { value: 's7', label: 'S7', port: 102, category: 'industrial' },
  { value: 'opcua', label: 'OPC UA TCP', port: 4840, category: 'industrial' },
  { value: 'mqtt', label: 'MQTT', port: 1883, category: 'messaging' },
  { value: 'mqtts', label: 'MQTTS', port: 8883, tls: true, category: 'messaging' },
  ...tcpInventoryServices
]

const baselineTcpCategory = {
  banner: 'web',
  tls: 'web',
  http: 'web',
  https: 'web',
  ssh: 'remote',
  ftp: 'remote',
  ftps: 'remote',
  telnet: 'remote',
  smb: 'remote',
  rdp: 'remote',
  smtp: 'mail',
  smtps: 'mail',
  pop3: 'mail',
  pop3s: 'mail',
  imap: 'mail',
  imaps: 'mail',
  redis: 'database',
  mysql: 'database',
  postgres: 'database',
  mongodb: 'database',
  memcached: 'database'
}

export const tcpServiceChoices = [
  ...nativeServices,
  ...[
    'banner', 'tls', 'http', 'https', 'ssh', 'ftp', 'telnet', 'smtp', 'pop3', 'imap',
    'redis', 'mysql', 'postgres', 'mongodb', 'smb', 'rdp', 'memcached', 'smtps',
    'ftps', 'pop3s', 'imaps'
  ].map(value => ({ value, label: value.toUpperCase(), category: baselineTcpCategory[value] || 'network' }))
]

export const udpServices = [
  { value: 'dns_udp', label: 'DNS UDP', port: 53, category: 'network' },
  { value: 'enip_udp', label: 'EtherNet/IP UDP', port: 44818, category: 'industrial' },
  { value: 'bacnet', label: 'BACnet/IP', port: 47808, category: 'industrial' },
  { value: 'ntp', label: 'NTP', port: 123, category: 'network' },
  { value: 'stun', label: 'STUN', port: 3478, category: 'network' },
  { value: 'snmp', label: 'SNMPv3', port: 161, category: 'network' },
  { value: 'coap', label: 'CoAP', port: 5683, category: 'messaging' },
  { value: 'rpcbind_udp', label: 'RPCbind UDP', port: 111, category: 'network' },
  { value: 'sql_browser', label: 'SQL Browser', port: 1434, category: 'database' },
  { value: 'http3', label: 'HTTP/3', port: 443, tls: true, category: 'web' },
  { value: 'quic', label: 'QUIC', port: 853, tls: true, category: 'web' },
  { value: 'dtls', label: 'DTLS', port: 5684, tls: true, category: 'web' },
  { value: 'tftp', label: 'TFTP', port: 69, category: 'remote' },
  { value: 'nbns', label: 'NBNS', port: 137, category: 'network' },
  { value: 'sip', label: 'SIP', port: 5060, category: 'network' },
  { value: 'memcached_udp', label: 'Memcached UDP', port: 11211, category: 'database' },
  { value: 'ike', label: 'IKE / IPsec', port: 500, category: 'network' },
  { value: 'ipmi', label: 'IPMI / RMCP', port: 623, category: 'remote' },
  { value: 'cldap', label: 'CLDAP', port: 389, category: 'network' },
  { value: 'l2tp', label: 'L2TP', port: 1701, category: 'network' }
]

export const defaultUdpServiceValues = udpServices.map(service => service.value)

export const serviceCategoryOrder = [
  'web',
  'database',
  'messaging',
  'remote',
  'mail',
  'network',
  'industrial'
]

const advertisedTcpProtocols = new Set(nativeServices.map(service => service.value))

// Retired passive-UDP protocols; kept only so historical results and old
// scanner capabilities still render a friendly label.
const retiredPassiveServices = [
  { value: 'opcua_pubsub', label: 'OPC UA UADP' },
  { value: 'enip_io', label: 'EtherNet/IP I/O' }
]
const protocols = [...nativeServices, ...udpServices, ...retiredPassiveServices]

export function automaticServiceRequirements(profile) {
  if (profile === 'udp_inventory') return [...defaultUdpServiceValues]
  return []
}

export function automaticProbeOptions(profile, values = {}) {
  if (!['service_inventory', 'vulnerability_scan', 'full_scan', 'udp_inventory'].includes(profile)) return {}
  const options = {}
  if (values.serverName?.trim()) options.server_name = values.serverName.trim()
  if (values.caPem?.trim()) options.tls_ca_pem = values.caPem.trim()
  if (profile === 'udp_inventory') return options
  if (values.dohPath?.trim() && values.dohPath.trim() !== '/dns-query') options.doh_path = values.dohPath.trim()
  if (Number(values.modbusUnitId ?? 1) !== 1) options.modbus_unit_id = Number(values.modbusUnitId)
  if (Number(values.s7Tsap ?? 258) !== 258) options.s7_tsap = Number(values.s7Tsap)
  if (Number(values.mqttVersion ?? 4) !== 4) options.mqtt_version = Number(values.mqttVersion)
  if (values.c2ActiveProbe === false) options.c2_active_probe = false
  return options
}

export function supportsRequiredServices(scanner, required = []) {
  const capabilities = scanner?.scan_capabilities
  if (required.length && (!Number.isInteger(capabilities?.max_service_probes)
    || capabilities.max_service_probes < required.length)) return false
  return required.every(service => Array.isArray(capabilities?.service_protocols)
    && capabilities.service_protocols.includes(service))
}

export function supportsTcpServices(scanner, tcpServices = []) {
  const checked = tcpServices.filter(service => advertisedTcpProtocols.has(service))
  if (!checked.length) return true
  const protocolsList = scanner?.scan_capabilities?.service_protocols
  return Array.isArray(protocolsList) && checked.every(service => protocolsList.includes(service))
}

export function supportsC2ActiveProbe(scanner) {
  const probes = scanner?.scan_capabilities?.c2_active_probes
  return Array.isArray(probes) && probes.length > 0
}

export function serviceLabel(service) {
  if (service === 'dns') return 'DNS'
  if (service === 'enip') return 'EtherNet/IP'
  if (service === 'opcua') return 'OPC UA'
  return protocols.find(item => item.value === service)?.label || service || '-'
}

export function nativeEvidence(data) {
  if (data?.schema_version !== 2 || !Array.isArray(data.evidence)) return []
  return data.evidence.filter(item => protocols.some(p => p.value === item?.module)
    && item?.result && !item.truncated).slice(0, 2)
}
