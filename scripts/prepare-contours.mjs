import { execFileSync } from 'node:child_process'
import { createWriteStream, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync } from 'node:fs'
import { once } from 'node:events'
import { resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { gzipSync } from 'node:zlib'
import { loadElevationGrid } from './elevation.mjs'
import { addLineToTiles, encodeTile, traceContour } from './contours.mjs'
import region from '../src/config/region.json' with { type: 'json' }

const output = 'public/maps/cangshan-contours.pmtiles'
const gridSource = loadElevationGrid()
if (!gridSource) throw new Error('Missing .map-cache/cangshan-elevation.bin. Run npm run prepare:elevation first.')
if (!existsSync('public/maps')) mkdirSync('public/maps', { recursive: true })

const scratch = mkdtempSync('.map-cache/contours-')
const values = new Int16Array(gridSource.width * gridSource.height)
let minimum = Infinity, maximum = -Infinity
for (let i = 0; i < values.length; i++) {
  const value = gridSource.samples.readInt16LE(i * 2)
  values[i] = value
  if (value !== -32768) {
    minimum = Math.min(minimum, value)
    maximum = Math.max(maximum, value)
  }
}
const grid = { ...gridSource, values }
const levels = []
for (let level = Math.ceil(minimum / 50) * 50; level <= maximum; level += 50) levels.push(level)
const lineFile = `${scratch}/contours.bin`
const lineStream = createWriteStream(lineFile)

async function writeLine({ elevation, points }) {
  const record = Buffer.allocUnsafe(6 + points.length * 8)
  record.writeUInt16LE(elevation, 0)
  record.writeUInt32LE(points.length, 2)
  for (let i = 0; i < points.length; i++) {
    record.writeFloatLE(points[i][0], 6 + i * 8)
    record.writeFloatLE(points[i][1], 10 + i * 8)
  }
  if (!lineStream.write(record)) await once(lineStream, 'drain')
}

try {
  console.log(`Extracting ${levels.length} contour levels at 50 m intervals from ${grid.width} × ${grid.height} DEM...`)
  for (let i = 0; i < levels.length; i++) {
    const elevation = levels[i]
    let lineCount = 0, pointCount = 0
    for (const line of traceContour(grid, elevation)) {
      await writeLine(line)
      lineCount++
      pointCount += line.points.length
    }
    console.log(`  ${elevation} m: ${lineCount.toLocaleString()} lines, ${pointCount.toLocaleString()} points (${i + 1}/${levels.length})`)
  }
  lineStream.end()
  await once(lineStream, 'close')

  const mbtiles = `${scratch}/contours.mbtiles`
  const temporaryArchive = `${scratch}/cangshan-contours.pmtiles`
  const database = new DatabaseSync(mbtiles)
  database.exec(`
    PRAGMA journal_mode=OFF;
    PRAGMA synchronous=OFF;
    CREATE TABLE metadata (name TEXT, value TEXT);
    CREATE TABLE tiles (zoom_level INTEGER, tile_column INTEGER, tile_row INTEGER, tile_data BLOB);
    CREATE UNIQUE INDEX tile_index ON tiles (zoom_level, tile_column, tile_row);
  `)
  const metadata = {
    name: 'Cangshan Contours',
    format: 'pbf',
    minzoom: '11',
    maxzoom: '15',
    bounds: `${region.west},${region.south},${region.east},${region.north}`,
    center: `${(region.west + region.east) / 2},${(region.south + region.north) / 2},11`,
    attribution: 'Elevation data: Copernicus DEM GLO-30',
    json: JSON.stringify({
      vector_layers: [{
        id: 'contours',
        description: '50 m elevation contours derived from Copernicus DEM GLO-30',
        minzoom: 11,
        maxzoom: 15,
        fields: { elevation: 'Number', index: 'Boolean' },
      }],
    }),
  }
  const insertMetadata = database.prepare('INSERT INTO metadata (name, value) VALUES (?, ?)')
  for (const [key, value] of Object.entries(metadata)) insertMetadata.run(key, value)
  const insertTile = database.prepare('INSERT INTO tiles (zoom_level, tile_column, tile_row, tile_data) VALUES (?, ?, ?, ?)')
  const lineBytes = readFileSync(lineFile)
  let archiveTiles = 0

  for (let zoom = 11; zoom <= 15; zoom++) {
    const interval = zoom === 11 ? 200 : zoom === 12 ? 100 : 50
    const tiles = new Map()
    const nextId = { value: 1 }
    let offset = 0, includedLines = 0
    while (offset < lineBytes.length) {
      const elevation = lineBytes.readUInt16LE(offset)
      const pointLength = lineBytes.readUInt32LE(offset + 2)
      offset += 6
      if (elevation % interval === 0) {
        const points = new Array(pointLength)
        for (let i = 0; i < pointLength; i++) {
          points[i] = [lineBytes.readFloatLE(offset + i * 8), lineBytes.readFloatLE(offset + i * 8 + 4)]
        }
        addLineToTiles({ elevation, points }, grid, zoom, tiles, nextId)
        includedLines++
      }
      offset += pointLength * 8
    }

    database.exec('BEGIN')
    try {
      for (const [key, features] of tiles) {
        const [x, y] = key.split('/').map(Number)
        const tile = gzipSync(encodeTile(features, levels), { level: 6 })
        insertTile.run(zoom, x, 2 ** zoom - 1 - y, tile)
        archiveTiles++
      }
      database.exec('COMMIT')
    } catch (error) {
      database.exec('ROLLBACK')
      throw error
    }
    console.log(`  z${zoom}: ${includedLines.toLocaleString()} contour lines across ${tiles.size.toLocaleString()} tiles`)
  }
  database.close()

  execFileSync('bash', ['scripts/ensure-pmtiles.sh'], { stdio: 'inherit' })
  const pmtiles = existsSync('.map-cache/pmtiles') ? resolve('.map-cache/pmtiles') : 'pmtiles'
  execFileSync(pmtiles, ['convert', mbtiles, temporaryArchive], { stdio: 'inherit' })
  execFileSync(pmtiles, ['verify', temporaryArchive], { stdio: 'inherit' })
  const info = execFileSync(pmtiles, ['show', temporaryArchive], { encoding: 'utf8' })
  if (!info.includes('tile type: mvt') || !info.includes('min zoom: 11') || !info.includes('max zoom: 15')) {
    throw new Error('Generated contour archive has unexpected vector-tile metadata')
  }
  renameSync(temporaryArchive, output)
  console.log(`Wrote ${archiveTiles.toLocaleString()} contour tiles to ${output}`)
} finally {
  lineStream.destroy()
  rmSync(scratch, { recursive: true, force: true })
}
