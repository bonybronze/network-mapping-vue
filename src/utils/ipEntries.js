import { isIpv4Target, isIpv6Target } from './scanTargets.js'

export function canonicalIp(value) {
  const text = String(value).trim()
  const v4 = isIpv4Target(text)
  if (!v4 && !isIpv6Target(text)) return null
  let [address, prefixText] = text.split('/')
  let prefix = Number(prefixText ?? (v4 ? 32 : 128))
  let bits
  if (v4) bits = address.split('.').reduce((bits, part) => (bits << 8n) | BigInt(part), 0n)
  else {
    address = address.replace(/\d+\.\d+\.\d+\.\d+$/, tail => {
      const parts = tail.split('.').map(Number)
      return `${((parts[0] << 8) | parts[1]).toString(16)}:${((parts[2] << 8) | parts[3]).toString(16)}`
    })
    const [left, right] = address.split('::').map(part => part ? part.split(':') : [])
    const groups = right ? [...left, ...Array(8 - left.length - right.length).fill('0'), ...right] : left
    bits = groups.reduce((bits, part) => (bits << 16n) | BigInt(`0x${part}`), 0n)
  }
  let width = v4 ? 32 : 128
  if (!v4 && prefix >= 96 && bits >> 32n === 65535n) { width = 32; prefix -= 96; bits &= 0xffffffffn }
  const hostBits = BigInt(width - prefix)
  bits = (bits >> hostBits) << hostBits
  if (width === 32) return `${[24n, 16n, 8n, 0n].map(shift => Number((bits >> shift) & 255n)).join('.')}/${prefix}`
  const groups = Array.from({ length: 8 }, (_, index) => Number((bits >> BigInt((7 - index) * 16)) & 65535n).toString(16))
  let start = -1, length = 1
  for (let index = 0; index < 8;) {
    if (groups[index] !== '0') { index++; continue }
    let end = index
    while (end < 8 && groups[end] === '0') end++
    if (end - index > length) { start = index; length = end - index }
    index = end
  }
  address = start < 0 ? groups.join(':') : `${groups.slice(0, start).join(':')}::${groups.slice(start + length).join(':')}`
  return `${address}/${prefix}`
}
export function ipValues(text) {
  return [...new Set(String(text).split(/[,\s]+/u).filter(Boolean).map(value => canonicalIp(value) || value))]
}
export function ipBatch(text) {
  const tokens = String(text).split(/[,\s]+/u).filter(Boolean)
  if (!tokens.length) return null
  const entries = tokens.map(canonicalIp)
  return entries.every(Boolean) ? [...new Set(entries)] : null
}
