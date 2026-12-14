import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream, existsSync } from 'node:fs'
import { mkdir, rename, rm, writeFile } from 'node:fs/promises'
import { gzipSync } from 'node:zlib'
import { fromFile } from 'geotiff'
import region from '../src/config/region.json' with { type: 'json' }
import { elevationFile, encodeElevationGrid } from './elevation.mjs'

const cache = '.map-cache/elevation'
const step = 1 / 3600
const refresh = process.argv.includes('--refresh')
await mkdir(cache, { recursive: true })

function tileName(lat, lng) {
  const north = `N${String(lat).padStart(2, '0')}_00`
  const east = `E${String(lng).padStart(3, '0')}_00`
  return `Copernicus_DSM_COG_10_${north}_${east}_DEM`
}

async function download(lat, lng) {
  const name = tileName(lat, lng)
  const path = `${cache}/${name}.tif`
  const url = `https://copernicus-dem-30m.s3.amazonaws.com/${name}/${name}.tif`
  if (existsSync(path) && !refresh) return path

  console.log(`Checking Copernicus DEM tile ${name}...`)
  const headers = execFileSync('curl', ['-fsSI', '--retry', '3', url], { encoding: 'utf8' })
  const etag = headers.match(/^etag:\s*"([a-f0-9-]+)"/im)?.[1]
  if (!etag || etag.includes('-')) throw new Error(`No single-part MD5 checksum advertised for ${name}`)

  console.log(`Downloading ${name}...`)
  const temporary = `${path}.tmp`
  if (refresh) await rm(temporary, { force: true })
  execFileSync('curl', ['-fsSL', '--retry', '3', '--continue-at', '-', url, '-o', temporary], { stdio: 'inherit' })
  const hash = createHash('md5')
  for await (const chunk of createReadStream(temporary)) hash.update(chunk)
  if (hash.digest('hex') !== etag.toLowerCase()) {
    await rm(temporary, { force: true })
    throw new Error(`Copernicus DEM checksum mismatch for ${name}`)
  }
  await rename(temporary, path)
  return path
}

const coordinates = [...new Set([
  `${Math.floor(region.south)}:${Math.floor(region.west)}`,
  `${Math.floor(region.south)}:${Math.floor(region.east)}`,
  `${Math.floor(region.north)}:${Math.floor(region.west)}`,
  `${Math.floor(region.north)}:${Math.floor(region.east)}`,
])].map(value => value.split(':').map(Number))
const paths = await Promise.all(coordinates.map(([lat, lng]) => download(lat, lng)))
const tiles = new Map()
for (const [index, [lat, lng]] of coordinates.entries()) {
  const path = paths[index]
  const tiff = await fromFile(path)
  const image = await tiff.getImage()
  const [originX, originY] = image.getOrigin()
  const [resolutionX, resolutionY] = image.getResolution()
  if (Math.abs(Math.abs(resolutionX) - step) > step * 0.02 ||
    Math.abs(Math.abs(resolutionY) - step) > step * 0.02) {
    throw new Error(`${path} is not a one-arc-second elevation tile`)
  }
  if (resolutionX < 0 || resolutionY > 0 ||
    Math.abs(originX - lng) > step * 0.02 || Math.abs(originY - (lat + 1)) > step * 0.02) {
    throw new Error(`${path} has an unexpected tile origin or axis direction`)
  }
  const data = await image.readRasters({ samples: [0], interleave: true })
  const key = `${lat}:${lng}`
  tiles.set(key, {
    data, width: image.getWidth(), height: image.getHeight(), originX, originY,
    resolutionX, resolutionY, pixelIsArea: image.pixelIsArea(),
    nodata: image.getGDALNoData(),
  })
  console.log(`Read ${image.getWidth()} × ${image.getHeight()} samples from ${tileName(lat, lng)}`)
}

const pixelIsArea = [...tiles.values()][0].pixelIsArea
const pixelOffset = pixelIsArea ? 0.5 : 0

function sourceValue(x, y) {
  const tileLng = Math.floor((x + pixelOffset) / 3600)
  const tileRow = Math.floor((y + pixelOffset) / 3600)
  const tileLat = 89 - tileRow
  const tile = tiles.get(`${tileLat}:${tileLng}`)
  if (!tile) return null
  const col = x - tileLng * 3600
  const row = y - tileRow * 3600
  if (col < 0 || row < 0 || col >= tile.width || row >= tile.height) return null
  const value = tile.data[row * tile.width + col]
  return Number.isFinite(value) && value !== tile.nodata && value !== -32767 ? value : null
}

function demSample(lng, lat) {
  let x = lng * 3600 - pixelOffset
  let y = (90 - lat) * 3600 - pixelOffset
  if (Math.abs(x - Math.round(x)) < 1e-7) x = Math.round(x)
  if (Math.abs(y - Math.round(y)) < 1e-7) y = Math.round(y)
  const x0 = Math.floor(x), y0 = Math.floor(y)
  const fx = x - x0, fy = y - y0
  const weighted = [
    [x0, y0, (1 - fx) * (1 - fy)],
    [x0 + 1, y0, fx * (1 - fy)],
    [x0, y0 + 1, (1 - fx) * fy],
    [x0 + 1, y0 + 1, fx * fy],
  ]
  let sum = 0, weight = 0
  for (const [sampleX, sampleY, amount] of weighted) {
    if (amount === 0) continue
    const value = sourceValue(sampleX, sampleY)
    if (value === null) return null
    sum += value * amount
    weight += amount
  }
  return sum / weight
}

const west = region.west
const north = region.north
const intervalsX = (region.east - west) / step
const intervalsY = (north - region.south) / step
if (Math.abs(intervalsX - Math.round(intervalsX)) > 1e-6 ||
  Math.abs(intervalsY - Math.round(intervalsY)) > 1e-6) {
  throw new Error('Region bounds must align to one-arc-second elevation grid coordinates')
}
const width = Math.round(intervalsX) + 1
const height = Math.round(intervalsY) + 1
const samples = Buffer.alloc(width * height * 2)
let valid = 0
console.log(`Sampling ${width.toLocaleString()} × ${height.toLocaleString()} regional grid points...`)
for (let y = 0; y < height; y++) {
  const lat = north - y * step
  for (let x = 0; x < width; x++) {
    const value = demSample(west + x * step, lat)
    if (value === null || !Number.isFinite(value) || value < -32767 || value > 32767) {
      samples.writeInt16LE(-32768, (y * width + x) * 2)
    } else {
      samples.writeInt16LE(Math.round(value), (y * width + x) * 2)
      valid++
    }
  }
  if (y && y % 400 === 0) console.log(`  ${y.toLocaleString()} / ${height.toLocaleString()} rows`)
}
const coverage = valid / (width * height)
if (coverage < 0.98) throw new Error(`Elevation grid has only ${(coverage * 100).toFixed(2)}% coverage`)

const { header } = encodeElevationGrid({ width, height, west, north, step, samples })
const compressed = gzipSync(Buffer.concat([header, samples]), { level: 9 })
await writeFile(`${elevationFile}.tmp`, compressed)
await rename(`${elevationFile}.tmp`, elevationFile)
console.log(`Wrote ${width} × ${height} elevation grid with ${(coverage * 100).toFixed(2)}% coverage (${compressed.length.toLocaleString()} bytes) to ${elevationFile}`)
