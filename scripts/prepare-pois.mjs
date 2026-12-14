import { existsSync, openAsBlob } from 'node:fs'
import { rename, writeFile } from 'node:fs/promises'
import { VectorTile } from '@mapbox/vector-tile'
import Pbf from 'pbf'
import { pinyin } from 'pinyin-pro'
import { FileSource, PMTiles } from 'pmtiles'
import landmarks from '../src/config/landmarks.json' with { type: 'json' }
import { elevationFile, loadElevationGrid } from './elevation.mjs'

const archive = 'public/maps/cangshan.pmtiles'
const file = new File([await openAsBlob(archive)], archive)
const map = new PMTiles(new FileSource(file))
const { maxZoom: z, minLon, minLat, maxLon, maxLat } = await map.getHeader()
const count = 2 ** z
const tileX = lng => Math.floor((lng + 180) / 360 * count)
const tileY = lat => Math.floor((1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) * count / 2)
const points = new Map()
const elevation = existsSync(elevationFile) ? loadElevationGrid() : null
let osmElevationCount = 0, demElevationCount = 0

// Only the highest native zoom contains the full set of point features.
for (let x = tileX(minLon); x <= tileX(maxLon); x++) {
  for (let y = tileY(maxLat); y <= tileY(minLat); y++) {
    const tile = await map.getZxy(z, x, y)
    if (!tile) continue
    const { layers } = new VectorTile(new Pbf(new Uint8Array(tile.data)))
    for (const source of ['pois', 'places']) {
      const layer = layers[source]
      if (!layer) continue
      for (let i = 0; i < layer.length; i++) {
        addPoint(layer.feature(i), source, x, y)
      }
    }
  }
}

function addPoint(feature, source, x, y) {
  const p = feature.properties
  const kind = source === 'places' ? p.kind_detail : p.kind
  if (feature.type !== 1 || !Object.hasOwn(landmarks, kind)) return
  const { geometry } = feature.toGeoJSON(x, y, z)
  if (geometry.type !== 'Point') return
  const [lng, lat] = geometry.coordinates
  if (lng < minLon || lng > maxLon || lat < minLat || lat > maxLat) return

  // Buffered tiles can include the same point on both sides of a seam.
  geometry.coordinates = [Number(lng.toFixed(6)), Number(lat.toFixed(6))]
  const key = `${source}:${feature.id ?? `${kind}:${geometry.coordinates}`}`
  if (points.has(key)) return
  const name = p['name:zh-Hans'] || p['name:zh'] || p.name || p['name:en']
  if (source === 'places' && !name) return
  const reading = name && /\p{Script=Han}/u.test(name) ? pinyin(name) : undefined
  const osmElevation = p.elevation === undefined || p.elevation === null
    ? NaN : Number.parseFloat(String(p.elevation).replace(/m$/i, '').trim())
  const height = Number.isFinite(osmElevation) ? osmElevation : elevation?.sample(lng, lat) ?? undefined
  const elevationSource = Number.isFinite(osmElevation) ? 'osm' : height === undefined ? undefined : 'dem'
  if (elevationSource === 'osm') osmElevationCount++
  else if (elevationSource === 'dem') demElevationCount++
  const majorPeak = kind === 'peak' && name && height >= 3600
  const { icon, zoom } = landmarks[kind]
  const properties = {
    kind, icon: icon ? `hike-${icon}` : undefined, name, elevation: height, elevationSource,
    // The archive's Daboqing uses the local reading of the final character.
    pinyin: name === '大波箐' ? 'Dà bō qìng' : reading && reading[0].toUpperCase() + reading.slice(1),
    lng: geometry.coordinates[0], lat: geometry.coordinates[1],
    english: p['name:en'] !== name ? p['name:en'] : undefined,
    minZoom: majorPeak ? 10 : !name && kind === 'attraction' ? 14 : zoom,
  }
  points.set(key, { type: 'Feature', geometry, properties })
}

if (!points.size) throw new Error('No landmarks found in the regional archive')
const output = 'public/maps/cangshan-pois.geojson'
await writeFile(`${output}.tmp`, JSON.stringify({ type: 'FeatureCollection', features: [...points.values()] }))
await rename(`${output}.tmp`, output)
console.log(`Extracted ${points.size} landmarks and settlements from zoom ${z} into ${output} (${osmElevationCount} OSM elevations, ${demElevationCount} DEM estimates)`)
