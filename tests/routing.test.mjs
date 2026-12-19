import assert from 'node:assert/strict'
import test from 'node:test'
import { classifyApproaches, findRoute, findTrailheadRoutes, toGpx } from '../src/routing.ts'
import { accessible, permissionDirections, walkableWay } from '../scripts/walking.mjs'

test('pedestrian access takes precedence, but blocked nodes and technical routes stay excluded', () => {
  assert.ok(walkableWay({ highway: 'footway', access: 'private', foot: 'yes' }))
  assert.ok(!accessible({ barrier: 'gate', locked: 'yes' }))
  assert.ok(!accessible({ barrier: 'fence' }))
  for (const tags of [{ foot: 'no' }, { access: 'private' }, { sac_scale: 'alpine_hiking' },
    { highway: 'motorway' }, { highway: 'cycleway' }, { 'foot:conditional': 'no @ (winter)' }]) {
    assert.ok(!walkableWay({ highway: 'path', ...tags }))
  }
})

test('technical grades and poor visibility require explicit inclusion in the walking-way filter', () => {
  assert.ok(walkableWay({ highway: 'path', sac_scale: 'demanding_mountain_hiking' }, false, true))
  assert.ok(walkableWay({ highway: 'path', sac_scale: 'alpine_hiking' }, false, false, true))
  assert.ok(walkableWay({ highway: 'path', trail_visibility: 'horrible' }, false, false, false, true))
  assert.ok(!walkableWay({ highway: 'path', sac_scale: 'difficult_alpine_hiking' }, false, true, true, true))
  assert.ok(!walkableWay({ highway: 'path', sac_scale: 'alpine_hiking', foot: 'no' }, true, true, true, true))
  assert.ok(!walkableWay({ highway: 'path', sac_scale: 'alpine_hiking', barrier: 'gate', locked: 'yes' },
    true, true, true, true))
})

test('permit ways are opt-in and explicit pedestrian restrictions and locked gates remain blocked', () => {
  const road = { highway: 'unclassified', access: 'permit' }
  assert.ok(!walkableWay(road))
  assert.ok(walkableWay(road, true))
  assert.equal(permissionDirections(road), 3)
  assert.ok(!walkableWay({ ...road, foot: 'no' }, true))
  assert.ok(!walkableWay({ ...road, foot: 'private' }, true))
  assert.ok(!walkableWay({ ...road, 'foot:conditional': 'yes @ (summer)' }, true))
  assert.ok(!accessible({ barrier: 'gate', locked: 'yes' }, true))
  assert.equal(permissionDirections({ highway: 'path', 'foot:forward': 'permit' }), 1)
  assert.equal(permissionDirections({ highway: 'path', 'foot:backward': 'permit' }), 2)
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

test('ordinary routes cannot traverse permission-required edges', () => {
  const nodes = [[100, 25], [100.01, 25], [100.02, 25], [100.03, 25]]
  const edges = [
    [0, 1, 'path', false], [1, 2, 'unclassified', false, 1], [2, 3, 'path', false],
  ]
  assert.match(findRoute({ nodes, edges }, nodes[0], nodes[3]).error, /connected/)
  assert.ok(findRoute({ nodes, edges }, nodes[3], nodes[1]).route)
})

test('snaps to a segment interior in either order without mutating the network', () => {
  const network = { nodes: [[100, 25], [100.01, 25]], edges: [[0, 1, 'path', true]] }
  const a = [100.003, 25.0001], b = [100.007, 25.0002]
  const { route } = findRoute(network, a, b)
  assert.deepEqual(route.line, [[100.003, 25], [100.007, 25]])
  assert.deepEqual(route.offsets.map(Math.round), [11, 22])
  assert.match(findRoute(network, b, a).error, /connected/)
  assert.match(findRoute(network, a, a).error, /same point/)
  assert.match(toGpx(route), /Endpoint gaps are not included in this track/)
  assert.equal(network.edges.length, 1)
  assert.equal(network.nodes.length, 2)
})

test('never connects crossing lines or invents an off-path link', () => {
  const nodes = [[100, 25], [100.01, 25], [100.005, 24.99], [100.005, 25.01]]
  const network = { nodes, edges: [[0, 1, 'path', false], [2, 3, 'service', false]] }
  assert.match(findRoute(network, nodes[0], nodes[3]).error, /connected/)
  assert.match(findRoute(network, nodes[0], [101, 26]).error, /150 m of the end/)
})

test('manual routes continue to avoid T3/T4 and poor-visibility ways', () => {
  const nodes = [[100, 25], [100.01, 25], [100.005, 25.005]]
  const edges = [
    [0, 1, 'path', false, 0, 'alpine_hiking', 'horrible'],
    [0, 2, 'path', false], [2, 1, 'path', false],
  ]
  const result = findRoute({ nodes, edges }, nodes[0], nodes[1])
  assert.ok(result.route)
  assert.deepEqual(result.route.line, [nodes[0], nodes[2], nodes[1]])
  assert.deepEqual(result.route.trailConditions, [])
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

test('lists direct approaches first and reports nearby ridge peaks in hiking order', () => {
  const summit = [100, 25]
  const nodes = [[99.97, 25], [100, 24.97], summit, [99.969, 25], [100, 24.969]]
  const edges = [
    [0, 2, 'path', false], [1, 2, 'path', false],
    [0, 3, 'service', false], [1, 4, 'service', false],
  ]
  const { routes } = findTrailheadRoutes({ nodes, edges }, summit)
  const ridge = routes.find(({ start }) => start[1] === 25)
  const direct = routes.find(({ start }) => start[0] === 100)
  const result = classifyApproaches([ridge, direct], summit, [
    { name: 'Second', lng: 99.99, lat: 25.0004 },
    { name: 'First', lng: 99.98, lat: 25 },
    { name: 'Too far', lng: 100.001, lat: 24.99 },
    { name: 'Trailhead', lng: 100, lat: 24.97 },
    { name: 'Summit', lng: 100, lat: 25 },
    { name: 'Subpeak', lng: 100, lat: 24.999 },
    { lng: 100, lat: 24.99 },
  ])
  assert.deepEqual(result.map(r => r.viaPeaks), [[], ['First', 'Second']])
  assert.equal(result[0].route, direct.route)
  assert.equal(result[1].route, ridge.route)
})

test('groups a different lower trail via landmarks under the same start and summit finish', () => {
  const nodes = [
    [100, 25], [100.01, 25], [100.02, 25], [100.04, 25], [99.999, 25],
    [100.01, 25.005], [100.015, 25.003], [100.01, 25.009],
  ]
  const edges = [
    [0, 1, 'path', false], [1, 2, 'path', false], [2, 3, 'path', false],
    [4, 0, 'residential', false], [0, 5, 'footway', true, 1],
    [5, 6, 'steps', false, 0, 'demanding_mountain_hiking'], [6, 2, 'path', false],
    [5, 7, 'path', false],
  ]
  const landmarks = [
    { name: 'Temple', point: nodes[6] },
    { name: 'Tree', point: [100.01, 25.0051] },
    { name: 'Dead end', point: nodes[7] },
    { name: 'Pass', point: nodes[2] },
  ]
  const find = (options = {}) => findTrailheadRoutes({ nodes, edges }, nodes[3],
    { landmarks, includePermitWays: true, ...options }).routes
  const routes = find()
  assert.equal(routes.length, 1)
  const [primary] = routes
  assert.deepEqual(primary.landmarks, ['Pass'])
  assert.deepEqual(primary.route.line, nodes.slice(0, 4))
  assert.equal(primary.alternatives.length, 1)
  const [alternative] = primary.alternatives
  assert.deepEqual(alternative.landmarks, ['Tree', 'Temple'])
  assert.deepEqual(alternative.route.line, [nodes[0], nodes[5], nodes[6], nodes[2], nodes[3]])
  assert.equal(alternative.route.usesPermitWays, true)
  assert.match(toGpx(alternative.route), /Demanding mountain hiking/)
  assert.ok(!toGpx(alternative.route).includes('25.0051'))
  assert.deepEqual(find({ includePermitWays: false })[0].alternatives, [])
  assert.deepEqual(find({ includeDemandingHiking: false })[0].alternatives, [])
  assert.deepEqual(find({ landmarks: [landmarks[2]] })[0].alternatives, [])
  edges[4] = [5, 0, 'footway', true]
  assert.deepEqual(find()[0].alternatives, [])
})

test('a cave visit retraces only a permitted two-way spur and includes both legs in GPX', () => {
  const nodes = [[100, 25], [100.01, 25], [100.03, 25], [99.999, 25],
    [100.01, 25.0004], [100.01, 25.0008]]
  const edges = [[0, 1, 'path', false], [1, 2, 'path', false], [3, 0, 'service', false],
    [1, 4, 'path', false], [4, 5, 'path', false, 1]]
  const landmarks = [4, 5].map(id => ({ point: nodes[id], kind: 'cave_entrance', name: 'Cave entrance' }))
  const find = (includePermitWays, points = landmarks) => findTrailheadRoutes({ nodes, edges }, nodes[2],
    { includePermitWays, landmarks: points }).routes[0]
  const primary = find(true)
  assert.equal(primary.alternatives.length, 1)
  const [visit] = primary.alternatives
  assert.deepEqual(visit.route.line, [0, 1, 4, 5, 4, 1, 2].map(id => nodes[id]))
  assert.ok(Math.abs(visit.route.distance - primary.route.distance - visit.spur) < 0.01)
  assert.equal(visit.route.usesPermitWays, true)
  assert.equal(toGpx(visit.route).match(/<trkpt /g).length, 7)
  assert.deepEqual(find(false, [landmarks[1]]).alternatives, [])
  edges[3] = [4, 1, 'path', true]
  assert.deepEqual(find(true).alternatives, [])
})

test('rejects a landmark detour with excessive low road walking or a disconnected waypoint', () => {
  const nodes = [
    [100, 25, 2020], [100.02, 25, 2300], [100.04, 25, 3200], [99.999, 25, 2020],
    [100.006, 25.004, 2070], [100.014, 25.004, 2090],
    [100.01, 24.995, 2100], [100.011, 24.995, 2100],
  ]
  const edges = [
    [0, 1, 'path', false], [1, 2, 'path', false], [3, 0, 'service', false],
    [0, 4, 'path', false], [4, 5, 'service', false], [5, 1, 'path', false],
    [6, 7, 'path', false],
  ]
  const landmarks = [{ name: 'Scenic point', point: nodes[4] }, { name: 'Isolated', point: nodes[6] }]
  const discover = () => findTrailheadRoutes({ nodes, edges }, nodes[2], { landmarks }).routes[0]
  assert.deepEqual(discover().alternatives, [])
  nodes[4][2] = nodes[5][2] = 2200
  assert.deepEqual(discover().alternatives.map(a => a.landmarks), [['Scenic point']])
})

test('routes to a reachable mapped trail within 500 m, without routing the gap to the peak', () => {
  const peak = [100, 25]
  const nodes = [
    [100.01, 25], [100.0048, 25], [100.003, 25], [100.011, 25],
    [100.0005, 25], [100.001, 25], // closer but disconnected path
  ]
  const edges = [
    [0, 1, 'path', false], [1, 2, 'path', false], [0, 3, 'residential', false],
    [4, 5, 'path', false],
  ]
  const { routes } = findTrailheadRoutes({ nodes, edges }, peak)
  assert.equal(routes.length, 1)
  const { route } = routes[0]
  assert.deepEqual(route.line.at(-1), nodes[2])
  assert.ok(route.offsets[1] > 300 && route.offsets[1] < 400)
  assert.ok(route.distance > 700 && route.distance < 800)
  assert.ok(!route.line.some(([lng, lat]) => lng === peak[0] && lat === peak[1]))
  assert.ok(!toGpx(route).includes(`lon="${peak[0]}"`))
})

test('prefers the closest reachable trail point even when the approach is longer', () => {
  const peak = [100, 25]
  const nodes = [
    [100.007, 25], [100.005, 25], [100.003, 25], [100.001, 25], peak,
    [100.0073, 25],
  ]
  const edges = [
    [0, 1, 'path', false], [1, 2, 'path', false], [2, 3, 'path', false],
    [3, 4, 'path', false], [0, 5, 'residential', false],
  ]
  const { routes } = findTrailheadRoutes({ nodes, edges }, peak)
  assert.equal(routes.length, 1)
  assert.deepEqual(routes[0].route.line.at(-1), peak)
  assert.equal(routes[0].route.offsets[1], 0)
  assert.ok(routes[0].route.distance > 700)
})

test('does not discover a peak approach when all mapped trails are more than 500 m away', () => {
  const nodes = [[100.01, 25], [100.008, 25], [100.011, 25]]
  const edges = [[0, 1, 'path', false], [0, 2, 'residential', false]]
  assert.deepEqual(findTrailheadRoutes({ nodes, edges }, [100, 25]).routes, [])
})

test('peak approaches include T3/T4 and poor-visibility tags by default and report the affected distances', () => {
  const peak = [100, 25]
  const nodes = [
    [100.01, 25, 2000], [100.005, 25, 3000], [100.003, 25, 4000], [100.011, 25, 2000],
  ]
  const edges = [
    [0, 1, 'path', false, 0, 'demanding_mountain_hiking', 'good'],
    [1, 2, 'path', false, 0, 'alpine_hiking', 'horrible'],
    [0, 3, 'residential', false],
  ]
  const { routes } = findTrailheadRoutes({ nodes, edges }, peak)
  assert.equal(routes.length, 1)
  const { route } = routes[0]
  assert.deepEqual(route.trailConditions.map(({ sacScale, trailVisibility }) => [sacScale, trailVisibility]), [
    ['demanding_mountain_hiking', undefined],
    ['alpine_hiking', 'horrible'],
  ])
  assert.ok(route.trailConditions[0].distance > 500 && route.trailConditions[0].distance < 600)
  assert.ok(route.trailConditions[1].distance > 200 && route.trailConditions[1].distance < 250)
  assert.match(toGpx(route), /Demanding mountain hiking \(T3\) for \d+ m/)
  assert.match(toGpx(route), /Alpine hiking \(T4\).*Extremely poor visibility/)
  assert.deepEqual(findTrailheadRoutes({ nodes, edges }, peak, { includeDemandingHiking: false }).routes, [])
  assert.deepEqual(findTrailheadRoutes({ nodes, edges }, peak, { includeAlpineHiking: false }).routes, [])
  assert.deepEqual(findTrailheadRoutes({ nodes, edges }, peak, { includePoorVisibility: false }).routes, [])
})

test('permit-required approaches are opt-in and reported on the route', () => {
  const nodes = [
    [100, 25, 2100], [100.01, 25, 2200], [100.011, 25, 2300],
    [100.021, 25, 2400], [99.999, 25, 2100],
  ]
  const edges = [
    [0, 1, 'path', false], [1, 2, 'unclassified', false, 3],
    [2, 3, 'path', false], [0, 4, 'residential', false],
  ]
  const network = { nodes, edges }
  assert.deepEqual(findTrailheadRoutes(network, nodes[3]).routes, [])
  const result = findTrailheadRoutes(network, nodes[3], { includePermitWays: true }).routes
  const route = result.find(({ start }) => start[0] === nodes[0][0] && start[1] === nodes[0][1])
  assert.ok(route)
  assert.ok(route.route.usesPermitWays)
})

test('skips over-limit summit targets and keeps the closest qualifying fallback', () => {
  const peak = [100, 25]
  const nodes = [[100, 25.11], [100, 25.004], [100, 25.003], peak, [100.001, 25.11]]
  const edges = [
    [0, 1, 'path', false], [1, 2, 'path', false], [2, 3, 'path', false],
    [0, 4, 'residential', false],
  ]
  const { routes } = findTrailheadRoutes({ nodes, edges }, peak)
  assert.equal(routes.length, 1)
  assert.deepEqual(routes[0].route.line, nodes.slice(0, 3))
  assert.ok(routes[0].route.distance <= 12_000)
})

test('trims leading roads from the start, profile, permits and GPX at the trail entrance', () => {
  const nodes = [
    [100, 25, 2700], [100.0005, 25, 2800], [100.04, 25, 3200], [99.999, 25, 2690],
    [100.0002, 25, 2750],
  ]
  const edges = [
    [0, 4, 'unclassified', false, 3], [4, 1, 'service', false],
    [1, 2, 'track', false], [0, 3, 'path', false],
  ]
  const result = findTrailheadRoutes({ nodes, edges }, nodes[2], { includePermitWays: true }).routes
  assert.equal(result.length, 1)
  const { start, route } = result[0]
  assert.deepEqual(start, nodes[1].slice(0, 2))
  assert.deepEqual(route.line, [start, nodes[2].slice(0, 2)])
  assert.equal(route.elevation.start, 2800)
  assert.equal(route.breakdown.tracks, route.distance)
  assert.equal(route.usesPermitWays, false)
  assert.ok(!toGpx(route).includes('<ele>2700</ele>'))
})

test('prefers starts in the elevation band, then avoids a permit for the same climb', () => {
  const nodes = [
    [100, 25, 1900], [100.001, 25, 2000], [100.002, 25, 2050],
    [100.01, 25, 2500], [100.04, 25, 3200],
  ]
  const edges = [
    [0, 1, 'service', false], [1, 2, 'service', false],
    [0, 3, 'path', false], [1, 3, 'path', false, 1],
    [3, 2, 'path', false, 1], [3, 4, 'path', false],
  ]
  const { routes } = findTrailheadRoutes({ nodes, edges }, nodes[4], { includePermitWays: true })
  assert.equal(routes.length, 1)
  assert.equal(routes[0].route.elevation.start, 2050)
  assert.equal(routes[0].route.usesPermitWays, false)
})

test('prefers a trailhead connected to a wider accessible road network', () => {
  const nodes = [
    [100.01, 25, 2200], [100.05, 25, 2300], [100.009, 25, 2200],
    [100.05, 25.04, 2100], [100.051, 25.04, 2100], [100.052, 25.04, 2100],
    [100.053, 25.04, 2100], [100.054, 25.04, 2100],
  ]
  const edges = [
    [0, 1, 'path', false], [0, 2, 'residential', false],
    [3, 1, 'path', false], [3, 4, 'unclassified', false],
    [4, 5, 'unclassified', false], [5, 6, 'unclassified', false],
    [6, 7, 'unclassified', false],
  ]
  const routes = findTrailheadRoutes({ nodes, edges }, nodes[1]).routes
  assert.equal(routes.length, 2)
  assert.deepEqual(routes[0].start, nodes[3].slice(0, 2))
  assert.deepEqual(routes[1].start, nodes[0].slice(0, 2))
})

test('deduplicates shared upper-mountain trails while retaining distinct lower access approaches', () => {
  const nodes = [
    [100.02, 25, 1000], [100.014, 25, 2000], [100.008, 25, 3000],
    [100.003, 25, 4000], [100.035, 25.01, 1000], [100.019, 25.01, 2000],
    [100.0201, 25, 1000], [100.0351, 25.01, 1000],
  ]
  const edges = [
    [0, 1, 'path', false], [1, 2, 'path', false], [2, 3, 'path', false],
    [4, 5, 'path', false], [5, 2, 'path', false],
    [0, 6, 'residential', false], [4, 7, 'residential', false],
  ]
  const { routes } = findTrailheadRoutes({ nodes, edges }, [100, 25])
  assert.equal(routes.length, 1)
  assert.equal(routes[0].route.line.at(-1)[0], nodes[3][0])
  assert.ok(routes[0].route.distance < 4_000)
})

test('deduplicates 77% shared trail but retains distinct approaches at 73%', () => {
  function approaches(delta) {
    const nodes = [
      [100, 25 + delta], [100, 25 - delta], [100, 25], [100.033, 25],
      [99.999, 25 + delta], [99.999, 25 - delta],
    ]
    const edges = [
      [0, 2, 'path', false], [1, 2, 'path', false], [2, 3, 'path', false],
      [0, 4, 'service', false], [1, 5, 'service', false],
    ]
    return findTrailheadRoutes({ nodes, edges }, nodes[3]).routes
  }
  assert.equal(approaches(0.009).length, 1)
  assert.equal(approaches(0.011).length, 2)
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
    [100, 25, 2025], [100, 25.08], [100, 25.09], [100, 25.10], [99.999, 25],
  ]
  const edges = [
    [0, 1, 'path', false], [1, 2, 'residential', false],
    [2, 3, 'path', false], [0, 4, 'residential', false],
  ]
  const result = findTrailheadRoutes({ nodes, edges }, nodes[3]).routes
  assert.equal(result.length, 1)
  assert.deepEqual(result[0].start, nodes[0].slice(0, 2))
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

test('still rejects a crossing with more than 10 percent of the hike on low roads', () => {
  const nodes = [
    [100, 25, 1900], [100.035, 25, 1900], [100.055, 25, 2200],
    [100.10, 25, 2200], [99.999, 25, 1900],
  ]
  const edges = [
    [0, 1, 'path', false], [1, 2, 'residential', false],
    [2, 3, 'path', false], [0, 4, 'residential', false],
  ]
  const result = findTrailheadRoutes({ nodes, edges }, nodes[3]).routes
  assert.ok(!result.some(({ start }) => start[0] === nodes[0][0] && start[1] === nodes[0][1]))
  assert.ok(result.some(({ start }) => start[0] === nodes[2][0] && start[1] === nodes[2][1]))
  assert.ok(result.every(({ route }) => route.breakdown.roads / route.distance <= 0.1 + 1e-9))
})

test('prefers a 2,000–2,050 m trail entrance when only the high road portion exceeds the cap', () => {
  const nodes = [
    [100, 25, 2025], [100, 25.04, 2050], [100, 25.055, 2150],
    [100, 25.10, 3000], [99.999, 25, 2025],
  ]
  const edges = [
    [0, 1, 'path', false], [1, 2, 'residential', false],
    [2, 3, 'path', false], [0, 4, 'service', false],
  ]
  const discover = () => findTrailheadRoutes({ nodes, edges }, nodes[3]).routes[0].route
  const route = discover()
  assert.equal(route.elevation.start, 2025)
  assert.ok(Math.abs(route.breakdown.roads / route.distance - 0.15) < 1e-9)
  assert.ok(Math.abs(route.highElevationRoadDistance / route.distance - 0.075) < 1e-9)
  nodes[1][2] = null
  assert.equal(discover().elevation.start, 2150)
  nodes[1][2] = 2100
  nodes[2][2] = 2100
  assert.equal(discover().elevation.start, 2100)
})

test('prefers the trail-only suffix over a road-heavy start in the preferred band', () => {
  const nodes = [
    [100, 25, 2020], [100, 25.01, 2150], [100, 25.04, 2300],
    [100, 25.07, 3000], [99.999, 25, 2020],
  ]
  const edges = [
    [0, 1, 'path', false], [1, 2, 'service', false],
    [2, 3, 'path', false], [0, 4, 'service', false],
  ]
  const { routes } = findTrailheadRoutes({ nodes, edges }, nodes[3])
  assert.equal(routes.length, 1)
  assert.equal(routes[0].route.elevation.start, 2300)
})

test('reports the portion of route roads above 2,100 m in both directions', () => {
  const nodes = [[100, 25, 2000], [100.001, 25, 2200], [100.002, 25, 2000]]
  const edges = [[0, 1, 'residential', false], [1, 2, 'residential', false]]
  const { route } = findRoute({ nodes, edges }, nodes[0], nodes[2])
  assert.ok(Math.abs(route.highElevationRoadDistance / route.breakdown.roads - 0.5) < 1e-6)
})
