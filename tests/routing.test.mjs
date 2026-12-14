import assert from 'node:assert/strict'
import test from 'node:test'
import { findRoute, toGpx } from '../src/routing.ts'
import { accessible, walkableWay } from '../scripts/walking.mjs'

test('pedestrian access takes precedence, but blocked nodes and technical routes stay excluded', () => {
  assert.ok(walkableWay({ highway: 'footway', access: 'private', foot: 'yes' }))
  assert.ok(!accessible({ barrier: 'gate', locked: 'yes' }))
  assert.ok(!accessible({ barrier: 'fence' }))
  for (const tags of [{ foot: 'no' }, { access: 'private' }, { sac_scale: 'alpine_hiking' },
    { highway: 'motorway' }, { highway: 'cycleway' }, { 'foot:conditional': 'no @ (winter)' }]) {
    assert.ok(!walkableWay({ highway: 'path', ...tags }))
  }
})

test('prefers a longer footpath but reports actual distance, not weighted cost', () => {
  const nodes = [[100, 25], [100.001, 25.0005], [100.002, 25], [100.003, 25]]
  const edges = [[0, 2, 'residential', false], [0, 1, 'path', false], [1, 2, 'footway', false], [2, 3, 'track', false]]
  const { route } = findRoute({ nodes, edges }, nodes[0], nodes[3])
  assert.deepEqual(route.line, nodes)
  assert.ok(route.distance > 329 && route.distance < 333)
  assert.equal(route.breakdown.roads, 0)
  assert.equal(route.distance, route.breakdown.paths + route.breakdown.tracks)
  assert.match(toGpx(route), /<trkpt lat="25.0005" lon="100.001"\/>/)
})

test('snaps to a segment interior in either order without mutating the network', () => {
  const network = { nodes: [[100, 25], [100.01, 25]], edges: [[0, 1, 'path', true]] }
  const a = [100.003, 25.0001], b = [100.007, 25.0002]
  const { route } = findRoute(network, a, b)
  assert.deepEqual(route.line, [[100.003, 25], [100.007, 25]])
  assert.deepEqual(route.offsets.map(Math.round), [11, 22])
  assert.match(findRoute(network, b, a).error, /connected/)
  assert.match(findRoute(network, a, a).error, /same point/)
  assert.equal(network.edges.length, 1)
  assert.equal(network.nodes.length, 2)
})

test('never connects crossing lines or invents an off-path link', () => {
  const nodes = [[100, 25], [100.01, 25], [100.005, 24.99], [100.005, 25.01]]
  const network = { nodes, edges: [[0, 1, 'path', false], [2, 3, 'service', false]] }
  assert.match(findRoute(network, nodes[0], nodes[3]).error, /connected/)
  assert.match(findRoute(network, nodes[0], [101, 26]).error, /150 m of the end/)
})
