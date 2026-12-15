import assert from 'node:assert/strict'
import test from 'node:test'
import Pbf from 'pbf'
import { VectorTile } from '@mapbox/vector-tile'
import { addLineToTiles, encodeTile, traceContour } from '../scripts/contours.mjs'

test('marching squares interpolates and stitches a linear elevation surface', () => {
  const grid = {
    width: 3, height: 2, west: 100, north: 26, step: 0.01,
    values: new Int16Array([0, 100, 200, 0, 100, 200]),
  }
  const lines = traceContour(grid, 50)
  assert.equal(lines.length, 1)
  assert.deepEqual(lines[0].points, [[0.5, 0], [0.5, 1]])
})

test('contour extraction respects NoData cells', () => {
  const grid = {
    width: 3, height: 2, west: 0, north: 1, step: 1,
    values: new Int16Array([0, 100, 200, 0, -32768, 200]),
  }
  assert.deepEqual(traceContour(grid, 50), [])
})

test('writes valid MVT line features with elevation and index properties', () => {
  const bytes = encodeTile([{
    id: 7, elevation: 2500, index: true,
    points: [[100, 200], [120, 220], [140, 180]],
  }], [2500, 2550])
  const tile = new VectorTile(new Pbf(bytes))
  const layer = tile.layers.contours
  assert.ok(layer)
  assert.equal(layer.extent, 4096)
  assert.equal(layer.length, 1)
  const feature = layer.feature(0)
  assert.equal(feature.id, 7)
  assert.deepEqual({ ...feature.properties }, { elevation: 2500, index: true })
  assert.deepEqual(feature.loadGeometry()[0].map(point => [point.x, point.y]),
    [[100, 200], [120, 220], [140, 180]])
})

test('clips and encodes contour lines into on-demand map tiles', () => {
  const grid = { west: 100, north: 26, step: 0.01 }
  const tiles = new Map()
  addLineToTiles({
    elevation: 2500,
    points: [[0, 0], [0.5, 0.5], [1, 1]],
  }, grid, 11, tiles, { value: 1 })
  assert.ok(tiles.size > 0)
  for (const features of tiles.values()) {
    assert.equal(features.length, 1)
    assert.ok(features[0].points.length >= 2)
  }
})
