import { execFileSync } from 'node:child_process'
import { existsSync, openAsBlob } from 'node:fs'
import { mkdtemp, readFile, rename, rm } from 'node:fs/promises'
import { VectorTile } from '@mapbox/vector-tile'
import Pbf from 'pbf'
import { FileSource, PMTiles } from 'pmtiles'
import { requiredRanges, revision, weights } from './map-assets.mjs'

const assets = `.map-cache/${revision}.tar.gz`
if (!existsSync(assets)) throw new Error('Missing cached fonts. Run npm run prepare:map first.')

const ranges = new Set(requiredRanges)
function include(text) {
  if (typeof text !== 'string') return
  for (const char of text) {
    const code = char.codePointAt(0)
    // MapLibre draws CJK locally. The Protomaps font archive covers only the BMP.
    if (code > 0xffff || /[\u3000-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uff00-\uffef]/u.test(char)) continue
    ranges.add(code - code % 256)
  }
}

const overlay = JSON.parse(await readFile('public/maps/cangshan-pois.geojson', 'utf8'))
for (const { properties } of overlay.features) {
  include(properties.name)
  include(properties.pinyin)
}

const archive = 'public/maps/cangshan.pmtiles'
const map = new PMTiles(new FileSource(new File([await openAsBlob(archive)], archive)))
const { minLon, minLat, maxLon, maxLat, maxZoom } = await map.getHeader()
const fields = ['name', 'name2', 'name3', 'name:zh', 'name:en', 'pgf:name', 'pgf:name2', 'pgf:name3',
  'addr_housenumber', 'shield_text', 'ref', 'ref:en']

// Overview tiles can contain different labels from the highest-detail tiles.
for (let z = 9; z <= maxZoom; z++) {
  const n = 2 ** z
  const tileX = lng => Math.floor((lng + 180) / 360 * n)
  const tileY = lat => Math.floor((1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) * n / 2)
  for (let x = tileX(minLon); x <= tileX(maxLon); x++) {
    for (let y = tileY(maxLat); y <= tileY(minLat); y++) {
      const tile = await map.getZxy(z, x, y)
      if (!tile) continue
      const { layers } = new VectorTile(new Pbf(new Uint8Array(tile.data)))
      for (const key of ['places', 'pois', 'roads', 'buildings', 'earth', 'water']) {
        const layer = layers[key]
        if (!layer) continue
        for (let i = 0; i < layer.length; i++) {
          const { properties } = layer.feature(i)
          for (const field of fields) include(properties[field])
        }
      }
    }
  }
}

const files = weights.flatMap(weight => Array.from(ranges, start =>
  `Noto Sans ${weight}/${start}-${start + 255}.pbf`))
const work = await mkdtemp('.map-cache/fonts-')
const destination = 'public/maps/fonts'
try {
  const entries = ['OFL.txt', ...files].map(file => `basemaps-assets-${revision}/fonts/${file}`)
  execFileSync('tar', ['-xzf', assets, '-C', work, '--strip-components=1', ...entries])
  // Replace the generated tree only after all requested files have been extracted.
  const previous = `${work}/old`
  if (existsSync(destination)) await rename(destination, previous)
  try {
    await rename(`${work}/fonts`, destination)
  } catch (error) {
    if (existsSync(previous)) await rename(previous, destination)
    throw error
  }
  console.log(`Prepared ${files.length} glyph files across ${weights.length} font styles.`)
} finally {
  await rm(work, { recursive: true, force: true })
}
