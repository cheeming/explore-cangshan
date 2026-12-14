import assert from 'node:assert/strict'
import test from 'node:test'
import { gzipSync } from 'node:zlib'
import { decodeElevationGrid, encodeElevationGrid, ElevationGrid } from '../scripts/elevation.mjs'
import { findRoute, toGpx } from '../src/routing.ts'

test('bilinearly samples the local elevation grid and preserves NoData', () => {
  const samples = Buffer.alloc(8)
  ;[100, 110, 120, 130].forEach((value, i) => samples.writeInt16LE(value, i * 2))
  const grid = new ElevationGrid(
    { width: 2, height: 2, west: 100, north: 25, step: 0.001 },
    samples,
  )
  assert.equal(grid.sample(100.0005, 24.9995), 115)
  assert.equal(grid.sample(101, 24.9995), null)
  samples.writeInt16LE(-32768, 0)
  assert.equal(grid.sample(100.0005, 24.9995), null)

  const { header } = encodeElevationGrid({ width: 2, height: 2, west: 100, north: 25, step: 0.001, samples })
  const decoded = decodeElevationGrid(gzipSync(Buffer.concat([header, samples])))
  assert.equal(decoded.sample(100.001, 25), 110)
})

test('calculates smoothed ascent and descent and exports track elevations', () => {
  const nodes = [
    [100, 25, 100], [100.0011, 25, 150], [100.0022, 25, 145],
    [100.0033, 25, 190], [100.0044, 25, 120],
  ]
  const edges = nodes.slice(1).map((_, index) => [index, index + 1, 'path', false])
  const network = { nodes, edges }
  const { route } = findRoute(network, nodes[0], nodes.at(-1))
  assert.deepEqual(route.elevation, {
    ascent: 95, descent: 75, start: 100, end: 120, min: 100, max: 190, coverage: 1,
  })
  assert.match(toGpx(route), /<ele>100<\/ele>/)
  assert.match(toGpx(route), /<ele>190<\/ele>/)
  assert.match(toGpx(route), /produced using Copernicus WorldDEM-30/)

  const reversed = findRoute(network, nodes.at(-1), nodes[0]).route
  assert.equal(reversed.elevation.ascent, 75)
  assert.equal(reversed.elevation.descent, 95)
  assert.equal(reversed.elevation.start, 120)
  assert.equal(reversed.elevation.end, 100)
})

test('ignores small elevation noise and reports incomplete samples instead of zero-filling', () => {
  const noisyNodes = [
    [100, 25, 100], [100.0011, 25, 102], [100.0022, 25, 99], [100.0033, 25, 101],
  ]
  const noisyEdges = noisyNodes.slice(1).map((_, index) => [index, index + 1, 'path', false])
  const noisy = findRoute({ nodes: noisyNodes, edges: noisyEdges }, noisyNodes[0], noisyNodes.at(-1)).route
  assert.equal(noisy.elevation.ascent, 0)
  assert.equal(noisy.elevation.descent, 0)

  const partialNodes = [[100, 25, 100], [100.0011, 25, null], [100.0022, 25, 120]]
  const partialEdges = [[0, 1, 'path', false], [1, 2, 'path', false]]
  const partial = findRoute({ nodes: partialNodes, edges: partialEdges }, partialNodes[0], partialNodes.at(-1)).route
  assert.equal(partial.profile[1].elevation, null)
  assert.equal(partial.elevation.coverage, 2 / 3)
  assert.equal(partial.elevation.start, 100)
  assert.equal(partial.elevation.end, 120)
  assert.match(toGpx(partial), /<trkpt lat="25" lon="100\.0011"\/>/)
})
