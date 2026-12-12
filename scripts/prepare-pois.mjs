import { openAsBlob } from 'node:fs'
import { rename, writeFile } from 'node:fs/promises'
import { VectorTile } from '@mapbox/vector-tile'
import Pbf from 'pbf'
import { pinyin } from 'pinyin-pro'
import { FileSource, PMTiles } from 'pmtiles'
import landmarks from '../src/config/landmarks.json' with { type: 'json' }

const archive = 'public/maps/cangshan.pmtiles'
const file = new File([await openAsBlob(archive)], archive)
const map = new PMTiles(new FileSource(file))
const { maxZoom: z, minLon, minLat, maxLon, maxLat } = await map.getHeader()
const count = 2 ** z
const tileX = lng => Math.floor((lng + 180) / 360 * count)
const tileY = lat => Math.floor((1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) * count / 2)
const points = new Map()

// Only the highest native zoom contains the full set of point features.
for (let x = tileX(minLon); x <= tileX(maxLon); x++) {
  for (let y = tileY(maxLat); y <= tileY(minLat); y++) {
    const tile = await map.getZxy(z, x, y)
    if (!tile) continue
    const { pois } = new VectorTile(new Pbf(new Uint8Array(tile.data))).layers
    if (!pois) continue
    for (let i = 0; i < pois.length; i++) {
      const feature = pois.feature(i)
      const p = feature.properties
      if (feature.type !== 1 || !Object.hasOwn(landmarks, p.kind)) continue
      const { geometry } = feature.toGeoJSON(x, y, z)
      if (geometry.type !== 'Point') continue
      const [lng, lat] = geometry.coordinates
      if (lng < minLon || lng > maxLon || lat < minLat || lat > maxLat) continue

      // Buffered tiles can include the same landmark on both sides of a seam.
      geometry.coordinates = [Number(lng.toFixed(6)), Number(lat.toFixed(6))]
      const key = feature.id ?? `${p.kind}:${geometry.coordinates}`
      if (points.has(key)) continue
      const name = p['name:zh-Hans'] || p['name:zh'] || p.name || p['name:en']
      const reading = name && /\p{Script=Han}/u.test(name) ? pinyin(name) : undefined
      const elevation = Number.isFinite(p.elevation) ? p.elevation : undefined
      const majorPeak = p.kind === 'peak' && name && elevation >= 3600
      const minZoom = majorPeak ? 10 : landmarks[p.kind].zoom
      const properties = {
        kind: p.kind, icon: `hike-${landmarks[p.kind].icon}`, name, elevation,
        pinyin: reading && reading[0].toUpperCase() + reading.slice(1),
        // MapLibre quantizes rendered geometry to the current tile grid.
        lng: geometry.coordinates[0], lat: geometry.coordinates[1],
        english: p['name:en'] !== name ? p['name:en'] : undefined,
        minZoom: !name && p.kind === 'attraction' ? 14 : minZoom,
      }
      points.set(key, { type: 'Feature', geometry, properties })
    }
  }
}

if (!points.size) throw new Error('No landmarks found in the regional archive')
const output = 'public/maps/cangshan-pois.geojson'
await writeFile(`${output}.tmp`, JSON.stringify({ type: 'FeatureCollection', features: [...points.values()] }))
await rename(`${output}.tmp`, output)
console.log(`Extracted ${points.size} landmarks from zoom ${z} into ${output}`)
