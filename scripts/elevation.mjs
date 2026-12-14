import { existsSync, readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'

export const elevationFile = '.map-cache/cangshan-elevation.bin'
const magic = 'CANGSHAN_DEM_V1'
const nodata = -32768

export class ElevationGrid {
  constructor(header, samples) {
    this.width = header.width
    this.height = header.height
    this.west = header.west
    this.north = header.north
    this.step = header.step
    this.samples = samples
  }

  sample(lng, lat) {
    let x = (lng - this.west) / this.step
    let y = (this.north - lat) / this.step
    if (x < -1e-7 || y < -1e-7 || x > this.width - 1 + 1e-7 || y > this.height - 1 + 1e-7) return null
    x = Math.max(0, Math.min(this.width - 1, x))
    y = Math.max(0, Math.min(this.height - 1, y))
    if (Math.abs(x - Math.round(x)) < 1e-7) x = Math.round(x)
    if (Math.abs(y - Math.round(y)) < 1e-7) y = Math.round(y)
    const x0 = Math.floor(x), y0 = Math.floor(y)
    const x1 = Math.min(x0 + 1, this.width - 1), y1 = Math.min(y0 + 1, this.height - 1)
    const fx = x - x0, fy = y - y0
    const weighted = [
      [x0, y0, (1 - fx) * (1 - fy)],
      [x1, y0, fx * (1 - fy)],
      [x0, y1, (1 - fx) * fy],
      [x1, y1, fx * fy],
    ]
    let sum = 0, weight = 0
    for (const [sampleX, sampleY, amount] of weighted) {
      if (amount === 0) continue
      const value = this.value(sampleX, sampleY)
      if (value === null) return null
      sum += value * amount
      weight += amount
    }
    return Math.round(sum / weight)
  }

  value(x, y) {
    const value = this.samples.readInt16LE((y * this.width + x) * 2)
    return value === nodata ? null : value
  }
}

export function loadElevationGrid(path = elevationFile) {
  if (!existsSync(path)) return null
  return decodeElevationGrid(readFileSync(path), path)
}

export function decodeElevationGrid(compressed, source = 'elevation grid') {
  const bytes = gunzipSync(compressed)
  const end = bytes.indexOf(10)
  if (end < 0) throw new Error(`Invalid elevation grid: ${source}`)
  const header = JSON.parse(bytes.subarray(0, end).toString())
  if (header.magic !== magic || bytes.length - end - 1 !== header.width * header.height * 2) {
    throw new Error(`Invalid or unsupported elevation grid: ${source}`)
  }
  return new ElevationGrid(header, bytes.subarray(end + 1))
}

export function encodeElevationGrid({ width, height, west, north, step, samples }) {
  const json = JSON.stringify({
    magic, source: 'Copernicus DEM GLO-30', verticalDatum: 'EGM2008',
    width, height, west, north, step,
  })
  const header = Buffer.from(`${json}${json.length % 2 === 0 ? ' ' : ''}\n`)
  return { header, samples }
}
