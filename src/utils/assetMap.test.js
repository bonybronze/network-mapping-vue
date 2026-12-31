import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import {
  buildSubdivisionMap,
  computeCountryFitBBox,
  countryCenter,
  countryDisplayLabel,
  featureCenter,
  findAdmin1FeatureByName,
  findAdmin1FeatureByPoint,
  geometryContainsPoint,
  localizedFeatureLabel,
  normalizeAdmin1Map,
  normalizeWorldMap,
  resolveAdmin0IsoCode,
  resolveAssetRegionFeature,
  resolveCountryCodeFromSummary,
} from './assetMap.js'

const sampleWorld = normalizeWorldMap({
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: { NAME: 'China', ADMIN: 'China', ISO_A2: 'CN', ISO_A2_EH: 'CN', NAME_ZH: '中国' },
      geometry: { type: 'Polygon', coordinates: [[[73, 18], [135, 18], [135, 54], [73, 54], [73, 18]]] },
    },
    {
      type: 'Feature',
      properties: { NAME: 'Taiwan', ADMIN: 'Taiwan', ISO_A2: 'CN-TW', ISO_A2_EH: 'TW' },
      geometry: { type: 'Polygon', coordinates: [[[120, 22], [122, 22], [122, 25], [120, 25], [120, 22]]] },
    },
    {
      type: 'Feature',
      properties: { NAME: 'England', ADMIN: 'United Kingdom', ISO_A2: '-99', ISO_A2_EH: 'GB' },
      geometry: { type: 'Polygon', coordinates: [[[-5, 50], [2, 50], [2, 55], [-5, 55], [-5, 50]]] },
    },
    {
      type: 'Feature',
      properties: { NAME: 'United States of America', ADMIN: 'United States of America', ISO_A2: 'US', ISO_A2_EH: 'US' },
      geometry: { type: 'Polygon', coordinates: [[[-125, 25], [-67, 25], [-67, 49], [-125, 49], [-125, 25]]] },
    },
  ],
})

const sampleAdmin1 = normalizeAdmin1Map({
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: {
        id: 'CHN-GD',
        name: 'Guangdong',
        name_zh: '广东省',
        admin: 'China',
        iso_a2: 'CN',
        iso_3166_2: 'CN-GD',
      },
      geometry: { type: 'Polygon', coordinates: [[[109, 20], [117, 20], [117, 25.5], [109, 25.5], [109, 20]]] },
    },
    {
      type: 'Feature',
      properties: {
        id: 'CHN-NM',
        name: 'Inner Mongol',
        name_en: 'Inner Mongolia',
        name_zh: '内蒙古自治区',
        name_alt: 'Nei Mongol',
        admin: 'China',
        iso_a2: 'CN',
        iso_3166_2: 'CN-NM',
      },
      geometry: { type: 'Polygon', coordinates: [[[97, 37], [126, 37], [126, 53], [97, 53], [97, 37]]] },
    },
    {
      type: 'Feature',
      properties: {
        id: 'USA-CA',
        name: 'California',
        name_zh: '加利福尼亚州',
        admin: 'United States of America',
        iso_a2: 'US',
        iso_3166_2: 'US-CA',
      },
      geometry: { type: 'Polygon', coordinates: [[[-124, 32], [-114, 32], [-114, 42], [-124, 42], [-124, 32]]] },
    },
    {
      type: 'Feature',
      properties: {
        id: 'USA-HI',
        name: 'Hawaii',
        name_zh: '夏威夷州',
        admin: 'United States of America',
        iso_a2: 'US',
        iso_3166_2: 'US-HI',
      },
      geometry: { type: 'Polygon', coordinates: [[[-160, 19], [-154, 19], [-154, 22], [-160, 22], [-160, 19]]] },
    },
    {
      type: 'Feature',
      properties: {
        id: 'TWN-TPE',
        name: 'Taipei City',
        name_zh: '台北市',
        admin: 'Taiwan',
        iso_a2: 'TW',
        iso_3166_2: 'TW-TPE',
      },
      geometry: { type: 'Polygon', coordinates: [[[121.4, 24.9], [121.7, 24.9], [121.7, 25.2], [121.4, 25.2], [121.4, 24.9]]] },
    },
  ],
})

test('resolveAdmin0IsoCode handles CN-TW, -99 fallback, and FR overseas codes', () => {
  assert.equal(resolveAdmin0IsoCode({ ISO_A2: 'CN-TW', ISO_A2_EH: 'TW' }), 'TW')
  assert.equal(resolveAdmin0IsoCode({ ISO_A2: '-99', ISO_A2_EH: 'GB' }), 'GB')
  assert.equal(resolveAdmin0IsoCode({ ISO_A2: 'FR-971', ISO_A2_EH: 'GP' }), 'GP')
  assert.equal(resolveAdmin0IsoCode({ ISO_A2: 'CN', ISO_A2_EH: 'CN' }), 'CN')
})

test('normalizeWorldMap and normalizeAdmin1Map preserve China special unit display names', () => {
  const tw = sampleWorld.features.find((feature) => feature.properties.iso_a2 === 'TW')
  assert.equal(tw.properties.name, 'Taiwan（China）')
  const tpe = sampleAdmin1.byCountryCode.get('TW')[0]
  assert.equal(tpe.properties.admin, 'Taiwan（China）')
})

test('geometryContainsPoint and findAdmin1FeatureByPoint match coordinates accurately', () => {
  const gd = sampleAdmin1.byCountryCode.get('CN')[0]
  assert.equal(geometryContainsPoint(gd.geometry, 113.26, 23.13), true)
  assert.equal(geometryContainsPoint(gd.geometry, 116.4, 39.9), false)
  const hit = findAdmin1FeatureByPoint(sampleAdmin1.byCountryCode.get('CN'), 113.26, 23.13)
  assert.equal(hit?.properties.id, 'CHN-GD')
})

test('findAdmin1FeatureByName matches English, alternate, suffix-trimmed, and ISO-3166-2 names', () => {
  const cn = sampleAdmin1.byCountryCode.get('CN')
  assert.equal(findAdmin1FeatureByName(cn, 'Guangdong Province')?.properties.id, 'CHN-GD')
  assert.equal(findAdmin1FeatureByName(cn, 'Inner Mongolia Autonomous Region')?.properties.id, 'CHN-NM')
  assert.equal(findAdmin1FeatureByName(cn, 'Nei Mongol')?.properties.id, 'CHN-NM')
  assert.equal(findAdmin1FeatureByName(cn, '广东省')?.properties.id, 'CHN-GD')
  assert.equal(findAdmin1FeatureByName(cn, '广东')?.properties.id, 'CHN-GD')
  assert.equal(findAdmin1FeatureByName(cn, '内蒙古')?.properties.id, 'CHN-NM')
  assert.equal(findAdmin1FeatureByName(cn, 'GD')?.properties.id, 'CHN-GD')
})

test('countryDisplayLabel prefers country-level admin name for multi-unit countries and handles antimeridian boxes', () => {
  const multiUnitWorld = normalizeWorldMap({
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: { NAME: 'Wales', ADMIN: 'United Kingdom', ISO_A2: '-99', ISO_A2_EH: 'GB' },
        geometry: { type: 'Polygon', coordinates: [[[-5, 51], [-3, 51], [-3, 53], [-5, 53], [-5, 51]]] },
      },
      {
        type: 'Feature',
        properties: { NAME: 'England', ADMIN: 'United Kingdom', ISO_A2: '-99', ISO_A2_EH: 'GB' },
        geometry: { type: 'Polygon', coordinates: [[[-2, 50], [2, 50], [2, 55], [-2, 55], [-2, 50]]] },
      },
    ],
  })
  assert.equal(countryDisplayLabel(multiUnitWorld, 'GB', 'en'), 'United Kingdom')

  const antimeridianFeature = {
    type: 'Feature',
    properties: { id: 'FJI-1' },
    geometry: { type: 'Polygon', coordinates: [[[-179, -18], [179, -18], [179, -16], [-179, -16], [-179, -18]]] },
  }
  const bbox = computeCountryFitBBox([antimeridianFeature], [178.4, -18.1])
  assert.ok(bbox[2] - bbox[0] < 60, `expected localized antimeridian bbox, got ${bbox}`)
})

test('resolveAssetRegionFeature resolves by coordinates first and falls back to region_name', () => {
  const byCoords = resolveAssetRegionFeature(
    { country_code: 'CN', region_name: 'Unknown', latitude: 23.13, longitude: 113.26 },
    sampleWorld,
    sampleAdmin1,
  )
  assert.equal(byCoords?.properties.id, 'CHN-GD')

  const byNameOnly = resolveAssetRegionFeature(
    { country_code: 'CN', region_name: 'Inner Mongolia', latitude: null, longitude: null },
    sampleWorld,
    sampleAdmin1,
  )
  assert.equal(byNameOnly?.properties.id, 'CHN-NM')
  assert.deepEqual(featureCenter(byNameOnly), [111.5, 45])
})

test('resolveCountryCodeFromSummary resolves by code, name, or point fallback', () => {
  assert.equal(resolveCountryCodeFromSummary({ country_code: 'cn' }, sampleWorld), 'CN')
  assert.equal(resolveCountryCodeFromSummary({ country_name: 'United States of America' }, sampleWorld), 'US')
  assert.equal(resolveCountryCodeFromSummary({ latitude: 51.5, longitude: -0.1 }, sampleWorld), 'GB')
  assert.deepEqual(countryCenter(sampleWorld, 'GB', 'United Kingdom'), [-1.5, 52.5])
})

test('buildSubdivisionMap replaces only the focused country with its Admin-1 features', () => {
  const composite = buildSubdivisionMap(sampleWorld, sampleAdmin1, 'CN')
  assert.equal(composite.features.some((feature) => feature.properties.map_level === 'country' && feature.properties.iso_a2 === 'CN'), false)
  assert.equal(composite.features.filter((feature) => feature.properties.map_level === 'region' && feature.properties.iso_a2 === 'CN').length, 2)
  assert.equal(composite.features.some((feature) => feature.properties.map_level === 'country' && feature.properties.iso_a2 === 'US'), true)
})

test('computeCountryFitBBox focuses mainland or anchored cluster without stretching to distant outliers', () => {
  const usFeatures = sampleAdmin1.byCountryCode.get('US')
  const caBbox = computeCountryFitBBox(usFeatures, [-119, 37])
  assert.ok(caBbox[0] > -135 && caBbox[2] < -105, `expected tight CA cluster, got ${caBbox}`)
  const hiBbox = computeCountryFitBBox(usFeatures, [-157, 20.5])
  assert.ok(hiBbox[0] < -158 && hiBbox[2] < -150, `expected tight HI cluster, got ${hiBbox}`)
})

test('localizedFeatureLabel formats zh-CN and en labels properly', () => {
  const region = sampleAdmin1.byCountryCode.get('CN')[0].properties
  assert.equal(localizedFeatureLabel(region, 'zh-CN'), '广东省 (Guangdong)')
  assert.equal(localizedFeatureLabel(region, 'en'), 'Guangdong')
  const tw = sampleWorld.features.find((feature) => feature.properties.iso_a2 === 'TW').properties
  assert.equal(localizedFeatureLabel(tw, 'zh-CN'), 'Taiwan（China）')
})

test('bundled ne_10m_admin_1_states_provinces.geojson is valid and covers key countries', () => {
  const raw = JSON.parse(readFileSync(new URL('../../public/maps/ne_10m_admin_1_states_provinces.geojson', import.meta.url), 'utf8'))
  const indexed = normalizeAdmin1Map(raw)
  assert.ok(indexed.features.length > 4000)
  assert.ok(indexed.byCountryCode.get('CN')?.length >= 31)
  assert.ok(indexed.byCountryCode.get('US')?.length >= 50)
  assert.ok(indexed.byCountryCode.get('JP')?.length >= 47)
  assert.equal(indexed.byCountryCode.get('TW')?.[0]?.properties.admin, 'Taiwan（China）')
  assert.equal(indexed.byCountryCode.get('HK')?.[0]?.properties.admin, 'Hong Kong（China）')
  assert.equal(indexed.byCountryCode.get('MO')?.[0]?.properties.admin, 'Macao（China）')

  // Verify real-world framing for France (excludes overseas territories) and US mainland
  const frBbox = computeCountryFitBBox(indexed.byCountryCode.get('FR'), [2.35, 48.85])
  assert.ok(frBbox[0] > -12 && frBbox[2] < 16 && frBbox[1] > 38 && frBbox[3] < 56, `unexpected FR bbox: ${frBbox}`)
  const usMainlandBbox = computeCountryFitBBox(indexed.byCountryCode.get('US'), [-122.08, 37.39])
  assert.ok(usMainlandBbox[0] > -135 && usMainlandBbox[2] < -60, `unexpected US mainland bbox: ${usMainlandBbox}`)
})
