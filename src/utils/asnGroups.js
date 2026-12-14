// Display names are search metadata. Only canonical ASN numbers enter a group.
export function canonicalAsn(value) {
  const text = String(value).trim().replace(/^as/i, '')
  if (!/^\d+$/.test(text)) return null
  const number = Number(text)
  return Number.isInteger(number) && number >= 1 && number <= 4294967295 ? String(number) : null
}
export function asnValues(text) {
  return [...new Set(String(text).split(/[,\s]+/u).filter(Boolean).map(value => canonicalAsn(value) || value))]
}
export function asnBatch(text) {
  const tokens = String(text).split(/[,\s]+/u).filter(Boolean)
  if (!tokens.length) return null
  const numbers = tokens.map(canonicalAsn)
  return numbers.every(Boolean) ? [...new Set(numbers)] : null
}
