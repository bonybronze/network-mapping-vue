export const MAP_COUNTRY_NAMES = {
  US: 'United States of America',
  CD: 'Dem. Rep. Congo',
  CF: 'Central African Rep.',
  DO: 'Dominican Rep.',
  PS: 'Palestine',
  TL: 'Timor-Leste',
  HK: 'Hong Kong（China）',
  MO: 'Macao（China）',
  TW: 'Taiwan（China）',
}

export const MAP_UNIT_DISPLAY_NAMES = {
  'Hong Kong': 'Hong Kong（China）',
  'Hong Kong S.A.R.': 'Hong Kong（China）',
  Macao: 'Macao（China）',
  'Macao S.A.R': 'Macao（China）',
  Macau: 'Macao（China）',
  'Macau S.A.R': 'Macao（China）',
  Taiwan: 'Taiwan（China）',
}

const REGION_SUFFIX_PATTERN = /\b(autonomous region|special administrative region|special municipality|provincial city|province|prefecture|municipality|state|region|oblast|krai|kray|republic|district|county|department|departement|canton|governorate|voivodeship|metropolitan|territory|sheng|shi|zizhiqu|do|to|fu|ken)\b/g
const ZH_REGION_SUFFIX_PATTERN = /(特别行政区|维吾尔自治区|回族自治区|壮族自治区|自治区|自治州|省|市|县|区)$/

export function validCoordinate(value, maximum) {
  if (value === null || value === undefined || value === '') return null
  const coordinate = Number(value)
  return Number.isFinite(coordinate) && Math.abs(coordinate) <= maximum ? coordinate : null
}

export function normalizeCountryCode(value) {
  const code = String(value || '').trim().toUpperCase()
  if (!code || code === '-99' || code === '-1') return ''
  if (code === 'CN-TW') return 'TW'
  return code
}

export function resolveAdmin0IsoCode(properties = {}) {
  const raw = String(properties.ISO_A2 || '').trim().toUpperCase()
  if (raw === 'CN-TW') return 'TW'
  if (raw && raw !== '-99' && !raw.includes('-')) return raw
  const fallback = String(properties.ISO_A2_EH || '').trim().toUpperCase()
  if (fallback === 'CN-TW') return 'TW'
  if (fallback && fallback !== '-99' && !fallback.includes('-')) return fallback
  return ''
}

export function formatCountryDisplayName(name) {
  const trimmed = String(name || '').trim()
  return MAP_UNIT_DISPLAY_NAMES[trimmed] || trimmed
}

export function normalizeWorldMap(geoJson) {
  if (geoJson?.type !== 'FeatureCollection' || !Array.isArray(geoJson.features)) {
    throw new Error('invalid GeoJSON feature collection')
  }

  return {
    ...geoJson,
    features: geoJson.features.map((feature, index) => {
      const props = feature.properties || {}
      const sourceName = String(props.NAME || props.NAME_EN || '').trim()
      const name = formatCountryDisplayName(sourceName)
      const admin = formatCountryDisplayName(props.ADMIN || sourceName)
      const isoA2 = resolveAdmin0IsoCode(props)
      const nameZh = String(props.NAME_ZH || '').trim()
      const id = `admin0:${isoA2 || 'XX'}:${index}`
      return {
        ...feature,
        _bounds: geometryBounds(feature.geometry),
        properties: {
          ...props,
          id,
          name,
          admin,
          iso_a2: isoA2,
          ...(nameZh ? { name_zh: nameZh } : {}),
          map_level: 'country',
        },
      }
    }),
  }
}

export function normalizeAdmin1Map(geoJson) {
  if (geoJson?.type !== 'FeatureCollection' || !Array.isArray(geoJson.features)) {
    throw new Error('invalid Admin-1 GeoJSON feature collection')
  }

  const byCountryCode = new Map()
  const features = geoJson.features.map((feature, index) => {
    const props = feature.properties || {}
    const isoA2 = normalizeCountryCode(props.iso_a2)
    const name = String(props.name || props.name_en || '').trim()
    const admin = formatCountryDisplayName(props.admin || '')
    const id = String(props.id || props.adm1_code || `admin1:${isoA2 || 'XX'}:${index}`)
    const normalized = {
      ...feature,
      _bounds: geometryBounds(feature.geometry),
      properties: {
        ...props,
        id,
        name,
        admin,
        iso_a2: isoA2,
        map_level: 'region',
      },
    }
    if (isoA2) {
      let bucket = byCountryCode.get(isoA2)
      if (!bucket) {
        bucket = []
        byCountryCode.set(isoA2, bucket)
      }
      bucket.push(normalized)
    }
    return normalized
  })

  return {
    type: 'FeatureCollection',
    features,
    byCountryCode,
  }
}

export function geometryBounds(geometry) {
  let west = Infinity
  let east = -Infinity
  let south = Infinity
  let north = -Infinity

  function visit(coordinates) {
    if (!Array.isArray(coordinates)) return
    if (Number.isFinite(coordinates[0]) && Number.isFinite(coordinates[1])) {
      west = Math.min(west, coordinates[0])
      east = Math.max(east, coordinates[0])
      south = Math.min(south, coordinates[1])
      north = Math.max(north, coordinates[1])
      return
    }
    coordinates.forEach(visit)
  }

  visit(geometry?.coordinates)
  return Number.isFinite(west) ? { west, east, south, north } : null
}

function boundsCenter(bounds) {
  return bounds ? [(bounds.west + bounds.east) / 2, (bounds.south + bounds.north) / 2] : null
}

function pointInRing(lon, lat, ring) {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0]
    const yi = ring[i][1]
    const xj = ring[j][0]
    const yj = ring[j][1]
    const intersects = ((yi > lat) !== (yj > lat))
      && (lon < ((xj - xi) * (lat - yi)) / ((yj - yi) || 1e-12) + xi)
    if (intersects) inside = !inside
  }
  return inside
}

function pointInPolygon(lon, lat, rings) {
  if (!Array.isArray(rings) || rings.length === 0) return false
  if (!pointInRing(lon, lat, rings[0])) return false
  for (let i = 1; i < rings.length; i += 1) {
    if (pointInRing(lon, lat, rings[i])) return false
  }
  return true
}

export function geometryContainsPoint(geometry, lon, lat, precomputedBounds = null) {
  if (!geometry || !Number.isFinite(lon) || !Number.isFinite(lat)) return false
  const bounds = precomputedBounds || geometryBounds(geometry)
  if (!bounds || lon < bounds.west || lon > bounds.east || lat < bounds.south || lat > bounds.north) {
    return false
  }
  if (geometry.type === 'Polygon') {
    return pointInPolygon(lon, lat, geometry.coordinates)
  }
  if (geometry.type === 'MultiPolygon') {
    return geometry.coordinates.some((polygon) => pointInPolygon(lon, lat, polygon))
  }
  return false
}

function featureBounds(feature) {
  if (!feature) return null
  if (feature._bounds !== undefined) return feature._bounds
  return geometryBounds(feature.geometry)
}

export function normalizeRegionToken(value) {
  return String(value || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[’'`]/g, '')
    .replace(/[-_/.,()（）]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function stripRegionSuffixes(normalized) {
  let result = normalized.replace(REGION_SUFFIX_PATTERN, ' ').replace(/\s+/g, ' ').trim()
  const zhTrimmed = result.replace(ZH_REGION_SUFFIX_PATTERN, '').trim()
  if (zhTrimmed.length >= 2) result = zhTrimmed
  return result
}

function featureCandidateNames(properties = {}) {
  const raw = [
    properties.name,
    properties.name_en,
    properties.name_zh,
    properties.iso_3166_2,
    properties.region,
    ...String(properties.name_alt || '').split('|'),
  ]
  const exact = new Set()
  const stripped = new Set()
  for (const item of raw) {
    const token = normalizeRegionToken(item)
    if (!token) continue
    exact.add(token)
    const compact = stripRegionSuffixes(token)
    if (compact) stripped.add(compact)
  }
  return { exact, stripped }
}

export function findAdmin1FeatureByName(features, regionName) {
  const token = normalizeRegionToken(regionName)
  if (!token || !Array.isArray(features) || features.length === 0) return null
  const stripped = stripRegionSuffixes(token)

  // Pass 1: exact normalized match on primary / alternate / localized names
  for (const feature of features) {
    const { exact } = featureCandidateNames(feature.properties)
    if (exact.has(token)) return feature
  }
  // Pass 2: match after stripping administrative suffixes ("Province", "Prefecture", "State", etc.)
  if (stripped) {
    for (const feature of features) {
      const { exact, stripped: candidateStripped } = featureCandidateNames(feature.properties)
      if (exact.has(stripped) || candidateStripped.has(stripped)) return feature
    }
  }
  // Pass 3: match ISO-3166-2 short code suffix (e.g. "CA" for "US-CA", "GD" for "CN-GD")
  for (const feature of features) {
    const code = normalizeRegionToken(feature.properties?.iso_3166_2)
    if (code && code.includes(' ') && code.split(' ').at(-1) === token) return feature
  }
  return null
}

export function findAdmin1FeatureByPoint(features, lon, lat) {
  if (!Array.isArray(features) || !Number.isFinite(lon) || !Number.isFinite(lat)) return null
  for (const feature of features) {
    if (geometryContainsPoint(feature.geometry, lon, lat, feature._bounds)) return feature
  }
  return null
}

export function resolveCountryCodeFromSummary(summary, worldMap) {
  if (!summary) return ''
  const direct = normalizeCountryCode(summary.country_code)
  if (direct) return direct

  const countryName = formatCountryDisplayName(summary.country_name)
  if (countryName && worldMap?.features) {
    const lower = countryName.toLowerCase()
    const match = worldMap.features.find((feature) => {
      const props = feature.properties || {}
      return props.name?.toLowerCase() === lower
        || props.admin?.toLowerCase() === lower
        || props.ADMIN?.toLowerCase() === lower
    })
    if (match?.properties?.iso_a2) return match.properties.iso_a2
  }

  const lat = validCoordinate(summary.latitude, 90)
  const lon = validCoordinate(summary.longitude, 180)
  if (lat !== null && lon !== null && worldMap?.features) {
    const match = worldMap.features.find((feature) => geometryContainsPoint(feature.geometry, lon, lat, feature._bounds))
    if (match?.properties?.iso_a2) return match.properties.iso_a2
  }
  return ''
}

export function countryCenter(worldMap, countryCode, countryName) {
  if (!worldMap?.features) return null
  const normalizedCode = normalizeCountryCode(countryCode)
  const targetName = MAP_COUNTRY_NAMES[normalizedCode] || formatCountryDisplayName(countryName)
  const matches = worldMap.features.filter((feature) => {
    const props = feature.properties || {}
    if (normalizedCode && props.iso_a2 === normalizedCode) return true
    if (targetName && (props.name === targetName || props.ADMIN === targetName || props.admin === targetName)) {
      return true
    }
    return false
  })
  const bounds = matches.map((feature) => featureBounds(feature)).filter(Boolean)
  if (!bounds.length) return null
  const merged = mergeMainClusterBounds(bounds, null)
  return boundsCenter(merged)
}

export function featureCenter(feature) {
  if (!feature?.geometry) return null
  return boundsCenter(featureBounds(feature))
}

export function resolveAssetRegionFeature(summary, worldMap, admin1Map) {
  if (!summary || !admin1Map) return null
  const countryCode = resolveCountryCodeFromSummary(summary, worldMap)
  const candidates = countryCode ? (admin1Map.byCountryCode.get(countryCode) || []) : []

  const lat = validCoordinate(summary.latitude, 90)
  const lon = validCoordinate(summary.longitude, 180)
  if (lat !== null && lon !== null) {
    if (candidates.length) {
      const byPoint = findAdmin1FeatureByPoint(candidates, lon, lat)
      if (byPoint) return byPoint
    } else {
      const byPointGlobal = findAdmin1FeatureByPoint(admin1Map.features, lon, lat)
      if (byPointGlobal) return byPointGlobal
    }
  }

  if (summary.region_name && candidates.length) {
    return findAdmin1FeatureByName(candidates, summary.region_name)
  }
  return null
}

function boxesClose(a, b, lonGap = 4.5, latGap = 4.5) {
  const dx = Math.max(0, a.west - b.east, b.west - a.east)
  const dy = Math.max(0, a.south - b.north, b.south - a.north)
  return dx <= lonGap && dy <= latGap
}

function pointToBoxDistance(lon, lat, box) {
  const dx = Math.max(0, box.west - lon, lon - box.east)
  const dy = Math.max(0, box.south - lat, lat - box.north)
  return Math.hypot(dx, dy)
}

/**
 * Combines bounding boxes into contiguous geographic clusters (by edge gap) so
 * distant overseas territories or antimeridian-crossing fragments (e.g.,
 * France's overseas departments, Hawaii/Alaska for contiguous US, Chukotka for
 * Russia) do not stretch framing across the globe.
 */
function mergeMainClusterBounds(boxList, anchorPoint) {
  if (!boxList.length) return null
  if (boxList.length === 1) {
    const only = boxList[0]
    if ((only.east - only.west) > 180 && anchorPoint && Number.isFinite(anchorPoint[0]) && Number.isFinite(anchorPoint[1])) {
      const [lon, lat] = anchorPoint
      return {
        west: Math.max(-180, lon - 12),
        east: Math.min(180, lon + 12),
        south: Math.max(-85, Math.min(only.south, lat - 8)),
        north: Math.min(85, Math.max(only.north, lat + 8)),
      }
    }
    return only
  }

  // Split out polygons that cross the antimeridian (span > 180 deg)
  const safeBoxes = boxList.filter((box) => (box.east - box.west) <= 180)
  if (!safeBoxes.length) {
    if (anchorPoint && Number.isFinite(anchorPoint[0]) && Number.isFinite(anchorPoint[1])) {
      const [lon, lat] = anchorPoint
      return {
        west: Math.max(-180, lon - 12),
        east: Math.min(180, lon + 12),
        south: Math.max(-85, lat - 8),
        north: Math.min(85, lat + 8),
      }
    }
    return boxList[0]
  }
  const working = safeBoxes

  // Connected components of nearby bounding boxes
  const visited = new Array(working.length).fill(false)
  const components = []
  for (let i = 0; i < working.length; i += 1) {
    if (visited[i]) continue
    const queue = [i]
    visited[i] = true
    const members = []
    while (queue.length) {
      const idx = queue.pop()
      members.push(working[idx])
      for (let j = 0; j < working.length; j += 1) {
        if (!visited[j] && boxesClose(working[idx], working[j])) {
          visited[j] = true
          queue.push(j)
        }
      }
    }
    const merged = {
      west: Math.min(...members.map((box) => box.west)),
      east: Math.max(...members.map((box) => box.east)),
      south: Math.min(...members.map((box) => box.south)),
      north: Math.max(...members.map((box) => box.north)),
    }
    const area = members.reduce((sum, box) => sum + Math.max(0.01, (box.east - box.west) * (box.north - box.south)), 0)
    components.push({ merged, area, count: members.length })
  }

  if (anchorPoint && Number.isFinite(anchorPoint[0]) && Number.isFinite(anchorPoint[1])) {
    const [lon, lat] = anchorPoint
    let closest = components[0]
    let bestDist = Infinity
    for (const component of components) {
      const dist = pointToBoxDistance(lon, lat, component.merged)
      if (dist < bestDist - 1e-6 || (Math.abs(dist - bestDist) <= 1e-6 && component.area > closest.area)) {
        bestDist = dist
        closest = component
      }
    }
    return closest.merged
  }

  components.sort((a, b) => (b.count * 2 + b.area) - (a.count * 2 + a.area))
  return components[0].merged
}

export function computeCountryFitBBox(features, anchorPoint = null) {
  if (!Array.isArray(features) || !features.length) return null
  const boxes = features.map((feature) => featureBounds(feature)).filter(Boolean)
  const merged = mergeMainClusterBounds(boxes, anchorPoint)
  if (!merged) return null

  const lonSpan = Math.max(merged.east - merged.west, 1.5)
  const latSpan = Math.max(merged.north - merged.south, 1.0)
  const padLon = Math.min(8, Math.max(0.4, lonSpan * 0.12))
  const padLat = Math.min(6, Math.max(0.3, latSpan * 0.14))

  return [
    Math.max(-180, merged.west - padLon),
    Math.max(-85, merged.south - padLat),
    Math.min(180, merged.east + padLon),
    Math.min(85, merged.north + padLat),
  ]
}

/**
 * Builds a composite GeoJSON for Admin-1 view: replaces the focused country's
 * Admin-0 polygon(s) with its Admin-1 subdivisions while keeping all other
 * countries as lightweight Admin-0 context (~300 features total instead of 4,596).
 */
export function buildSubdivisionMap(worldMap, admin1Map, focusedCountryCode) {
  if (!worldMap?.features) return null
  const code = normalizeCountryCode(focusedCountryCode)
  const subdivisions = (code && admin1Map?.byCountryCode?.get(code)) || []
  if (!subdivisions.length) return worldMap

  const contextCountries = worldMap.features.filter((feature) => feature.properties?.iso_a2 !== code)
  return {
    type: 'FeatureCollection',
    features: [...contextCountries, ...subdivisions],
  }
}

export function countryDisplayLabel(worldMap, countryCode, locale = 'zh-CN') {
  const code = normalizeCountryCode(countryCode)
  if (!code || !worldMap?.features) return code
  const matches = worldMap.features.filter((feature) => feature.properties?.iso_a2 === code)
  if (!matches.length) return code
  // For multi-unit countries (e.g. GB: England/Scotland/Wales, PT: Portugal/Madeira),
  // prefer the country-level admin name rather than the first sub-unit's name.
  if (matches.length > 1) {
    const sovereign = matches.find((feature) => {
      const p = feature.properties || {}
      return p.name && p.admin && p.name === p.admin
    }) || matches[0]
    const adminName = sovereign.properties?.admin || sovereign.properties?.name || code
    return localizedFeatureLabel({
      ...sovereign.properties,
      name: adminName,
      name_en: adminName,
      name_zh: sovereign.properties?.name === adminName ? sovereign.properties?.name_zh : '',
      map_level: 'country',
    }, locale)
  }
  return localizedFeatureLabel(matches[0].properties, locale)
}

export function localizedFeatureLabel(properties = {}, locale = 'zh-CN') {
  const isZh = String(locale || '').toLowerCase().startsWith('zh')
  const primaryEn = String(properties.name_en || properties.name || '').trim()
  const primaryZh = String(properties.name_zh || '').trim()

  if (properties.map_level === 'country') {
    const base = String(properties.name || primaryEn).trim()
    if (isZh && primaryZh && !base.includes('（China）')) {
      return primaryZh === base ? base : `${primaryZh} (${base})`
    }
    return base
  }

  if (isZh && primaryZh) {
    return primaryEn && primaryEn !== primaryZh ? `${primaryZh} (${primaryEn})` : primaryZh
  }
  return primaryEn || primaryZh
}
