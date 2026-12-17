import assert from 'node:assert/strict'
import test from 'node:test'
import { findRoute, findTrailheadRoutes, toGpx } from '../src/routing.ts'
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

test('discovers distinct road-to-trail approaches and respects one-way walking direction', () => {
  const nodes = [
    [100, 25], [100, 25.01], [100, 25.02],       // approach one and summit
    [100.02, 25], [100.01, 25.01],               // approach two
    [99.999, 25], [100.021, 25],                 // road access
    [100.04, 25], [100.03, 25.01], [100.041, 25], // one-way dead end
    [100.0005, 25], [100.0015, 25],              // duplicate nearby trailhead
    [100.12, 25.12], [100.121, 25.12],           // outside the 15 km radius
  ]
  const edges = [
    [0, 1, 'path', false], [1, 2, 'footway', false], [5, 0, 'residential', false],
    [3, 4, 'track', false], [4, 2, 'path', false], [3, 6, 'service', false],
    [8, 7, 'path', true], [7, 9, 'residential', false],
    [10, 1, 'path', false], [10, 11, 'residential', false],
    [12, 2, 'path', false], [12, 13, 'residential', false],
  ]
  const result = findTrailheadRoutes({ nodes, edges }, nodes[2])
  assert.equal(result.routes.length, 2)
  assert.deepEqual(result.routes.map(({ start }) => start), [nodes[3], nodes[10]])
  for (const { route } of result.routes) {
    assert.deepEqual(route.line.at(-1), nodes[2])
    assert.ok(route.breakdown.roads / route.distance <= 0.1 + 1e-9)
  }
})

test('limits one-way approaches to 12 km while keeping the 15 km trailhead radius', () => {
  function findApproaches(delta) {
    const nodes = [[100, 25], [100, 25 + delta], [99.999, 25]]
    const edges = [[0, 1, 'path', false], [0, 2, 'residential', false]]
    return findTrailheadRoutes({ nodes, edges }, nodes[1]).routes
  }

  const belowLimit = findApproaches(0.107)
  assert.equal(belowLimit.length, 1)
  assert.ok(belowLimit[0].route.distance < 12_000)
  assert.ok(belowLimit[0].route.distance > 11_800)
  assert.deepEqual(findApproaches(0.109), [])
})

test('allows a one-way approach with exactly 10 percent road distance', () => {
  const nodes = [
    [100, 25], [100, 25.08], [100, 25.09], [100, 25.10], [99.999, 25],
  ]
  const edges = [
    [0, 1, 'path', false], [1, 2, 'residential', false],
    [2, 3, 'path', false], [0, 4, 'residential', false],
  ]
  const result = findTrailheadRoutes({ nodes, edges }, nodes[3]).routes
  assert.equal(result.length, 1)
  assert.deepEqual(result[0].start, nodes[0])
  assert.ok(Math.abs(result[0].route.breakdown.roads / result[0].route.distance - 0.1) < 1e-9)
})

test('rejects a route over 10 percent road distance but keeps its trail-only suffix', () => {
  const nodes = [
    [100, 25, 1800], [100.05, 25, 1800], [100.07, 25, 1800],
    [100.09, 25, 1800], [99.999, 25, 1800],
  ]
  const edges = [
    [0, 1, 'path', false], [1, 2, 'residential', false],
    [2, 3, 'path', false], [0, 4, 'residential', false],
  ]
  const result = findTrailheadRoutes({ nodes, edges }, nodes[3]).routes
  assert.ok(result.some(({ start }) => start[0] === nodes[2][0] && start[1] === nodes[2][1]))
  assert.ok(!result.some(({ start }) => start[0] === nodes[0][0] && start[1] === nodes[0][1]))
  assert.ok(result.every(({ route }) => route.breakdown.roads / route.distance <= 0.1 + 1e-9))
})

test('exempts only the above-2000 m portion of road distance from the 10 percent cap', () => {
  const nodes = [
    [100, 25, 1900], [100.035, 25, 1900], [100.055, 25, 2100],
    [100.10, 25, 2100], [99.999, 25, 1900],
  ]
  const edges = [
    [0, 1, 'path', false], [1, 2, 'residential', false],
    [2, 3, 'path', false], [0, 4, 'residential', false],
  ]
  const result = findTrailheadRoutes({ nodes, edges }, nodes[3]).routes
  const approach = result.find(({ start }) => start[0] === nodes[0][0] && start[1] === nodes[0][1])
  assert.ok(approach)
  assert.ok(approach.route.breakdown.roads / approach.route.distance > 0.1)
  assert.ok(
    (approach.route.breakdown.roads - approach.route.highElevationRoadDistance) / approach.route.distance
      <= 0.1 + 1e-9,
  )
  assert.ok(Math.abs(
    approach.route.highElevationRoadDistance / approach.route.breakdown.roads - 0.5,
  ) < 1e-6)
})
