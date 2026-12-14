import TinyQueue from 'tinyqueue'

export type Point = [number, number] // longitude, latitude
type Edge = [number, number, string, boolean] // from, to, highway, one-way on foot
type NetworkNode = [number, number, (number | null)?]
export type Network = { nodes: NetworkNode[]; edges: Edge[] }
export type ProfilePoint = { point: Point; distance: number; elevation: number | null }
export type ElevationStats = {
  ascent: number
  descent: number
  start: number | null
  end: number | null
  min: number
  max: number
  coverage: number
}
export type Route = {
  line: Point[]
  distance: number
  offsets: [number, number]
  breakdown: { paths: number; tracks: number; roads: number }
  profile: ProfilePoint[]
  elevation: ElevationStats | null
}
export type RouteResult = { route: Route } | { error: string }

const profile: Record<string, [number, keyof Route['breakdown']]> = {
  footway: [1, 'paths'], path: [1, 'paths'], steps: [1.1, 'paths'], pedestrian: [1.1, 'paths'],
  track: [1.2, 'tracks'], bridleway: [1.3, 'paths'], cycleway: [1.4, 'paths'],
  living_street: [1.5, 'roads'], residential: [1.8, 'roads'], service: [2, 'roads'],
  unclassified: [2, 'roads'], tertiary: [3, 'roads'], secondary: [5, 'roads'], primary: [8, 'roads'],
}
const snapLimit = 150
const rad = Math.PI / 180

function metres(a: { 0: number; 1: number }, b: { 0: number; 1: number }) {
  const h = Math.sin((b[1] - a[1]) * rad / 2) ** 2 +
    Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * Math.sin((b[0] - a[0]) * rad / 2) ** 2
  return 12742000 * Math.asin(Math.sqrt(h))
}

// Split a private copy of the nearest segment. A second snap can then land on
// either half of the same segment without losing its pedestrian direction.
function snap(nodes: NetworkNode[], edges: Edge[], point: Point) {
  const scale = Math.cos(point[1] * rad)
  const radius = snapLimit / 110000
  let best = -1, offset = Infinity, fraction = 0
  let projected = point
  for (let i = 0; i < edges.length; i++) {
    const a = nodes[edges[i][0]], b = nodes[edges[i][1]]
    if (Math.min(a[1], b[1]) > point[1] + radius || Math.max(a[1], b[1]) < point[1] - radius) continue
    const dx = (b[0] - a[0]) * scale, dy = b[1] - a[1]
    const length2 = dx * dx + dy * dy
    if (!length2) continue
    const t = Math.max(0, Math.min(1, ((point[0] - a[0]) * scale * dx + (point[1] - a[1]) * dy) / length2))
    const candidate: Point = [a[0] + (b[0] - a[0]) * t, a[1] + dy * t]
    const gap = metres(candidate, point)
    if (gap < offset) {
      best = i
      offset = gap
      projected = candidate
      fraction = t
    }
  }
  if (offset > snapLimit) return null
  const [a, b, kind, oneWay] = edges[best]
  if (fraction === 0 || fraction === 1) return { id: fraction === 0 ? a : b, offset }
  const startElevation = nodes[a][2]
  const endElevation = nodes[b][2]
  const elevation = Number.isFinite(startElevation) && Number.isFinite(endElevation)
    ? startElevation! + (endElevation! - startElevation!) * fraction : null
  const id = nodes.push([projected[0], projected[1], elevation]) - 1
  edges[best] = [a, id, kind, oneWay]
  edges.push([id, b, kind, oneWay])
  return { id, offset }
}

export function findRoute(network: Network, start: Point, end: Point): RouteResult {
  const nodes = network.nodes.slice(), edges = network.edges.slice()
  const from = snap(nodes, edges, start)
  const to = snap(nodes, edges, end)
  if (!from || !to) return { error: `No walkable path within ${snapLimit} m of the ${!from ? 'start' : 'end'}. Try another place.` }
  if (from.id === to.id) return { error: 'Both places meet the same point on the path. Choose a different place.' }

  // Compact adjacency lists: arc 2i is the forward edge, 2i+1 its reverse.
  const head = new Int32Array(nodes.length).fill(-1)
  const next = new Int32Array(edges.length * 2)
  for (let i = 0; i < edges.length; i++) {
    const [a, b, , oneWay] = edges[i]
    next[2 * i] = head[a]
    head[a] = 2 * i
    if (!oneWay) {
      next[2 * i + 1] = head[b]
      head[b] = 2 * i + 1
    }
  }

  // All multipliers are >= 1, so direct distance is an admissible A* estimate.
  const cost = new Float64Array(nodes.length).fill(Infinity)
  const previous = new Int32Array(nodes.length).fill(-1)
  const queue = new TinyQueue<{ id: number; cost: number; estimate: number }>([], (a, b) => a.estimate - b.estimate)
  cost[from.id] = 0
  queue.push({ id: from.id, cost: 0, estimate: 0 })
  while (queue.length) {
    const current = queue.pop()!
    const id = current.id
    if (current.cost !== cost[id]) continue
    if (id === to.id) break
    for (let arc = head[id]; arc !== -1; arc = next[arc]) {
      const [a, b, kind] = edges[arc >> 1]
      const neighbor = arc % 2 ? a : b
      const candidate = cost[id] + metres(nodes[id], nodes[neighbor]) * profile[kind][0]
      if (candidate >= cost[neighbor]) continue
      previous[neighbor] = arc
      cost[neighbor] = candidate
      queue.push({ id: neighbor, cost: candidate, estimate: candidate + metres(nodes[neighbor], nodes[to.id]) })
    }
  }
  if (previous[to.id] < 0) return { error: 'No connected walking route found. Try another start or end.' }

  const reverseIds = [to.id]
  const reverseArcs: number[] = []
  let id = to.id
  while (id !== from.id) {
    const arc = previous[id]
    if (arc < 0) return { error: 'No connected walking route found. Try another start or end.' }
    reverseArcs.push(arc)
    const [a, b] = edges[arc >> 1]
    id = arc % 2 ? b : a
    reverseIds.push(id)
  }
  const ids = reverseIds.reverse()
  const arcs = reverseArcs.reverse()
  const breakdown = { paths: 0, tracks: 0, roads: 0 }
  const profileData: ProfilePoint[] = [{
    point: [nodes[ids[0]][0], nodes[ids[0]][1]],
    distance: 0,
    elevation: Number.isFinite(nodes[ids[0]][2]) ? nodes[ids[0]][2]! : null,
  }]
  let routeDistance = 0
  for (let i = 0; i < arcs.length; i++) {
    const arc = arcs[i]
    const [, , kind] = edges[arc >> 1]
    const fromId = ids[i], toId = ids[i + 1]
    const segmentDistance = metres(nodes[fromId], nodes[toId])
    breakdown[profile[kind][1]] += segmentDistance
    routeDistance += segmentDistance
    profileData.push({
      point: [nodes[toId][0], nodes[toId][1]],
      distance: routeDistance,
      elevation: Number.isFinite(nodes[toId][2]) ? nodes[toId][2]! : null,
    })
  }
  const distance = breakdown.paths + breakdown.tracks + breakdown.roads
  return {
    route: {
      line: profileData.map(sample => sample.point),
      distance,
      offsets: [from.offset, to.offset],
      breakdown,
      profile: profileData,
      elevation: summarizeElevation(profileData),
    },
  }
}

function summarizeElevation(profile: ProfilePoint[]): ElevationStats | null {
  const valid = profile.filter(sample => sample.elevation !== null)
  if (valid.length < 2) return null

  const smooth = profile.map((sample, index) => {
    if (sample.elevation === null) return null
    let sum = 0, count = 0
    for (let i = index; i >= 0 && sample.distance - profile[i].distance <= 30; i--) {
      const elevation = profile[i].elevation
      if (elevation !== null) { sum += elevation; count++ }
    }
    for (let i = index + 1; i < profile.length && profile[i].distance - sample.distance <= 30; i++) {
      const elevation = profile[i].elevation
      if (elevation !== null) { sum += elevation; count++ }
    }
    return sum / count
  })
  let ascent = 0, descent = 0
  let index = 0
  while (index < smooth.length) {
    while (index < smooth.length && smooth[index] === null) index++
    if (index === smooth.length) break
    let anchor = smooth[index]!, extreme = anchor, direction = 0
    for (index++; index < smooth.length && smooth[index] !== null; index++) {
      const value = smooth[index]!
      if (direction === 0) {
        if (value >= extreme) extreme = value
        else if (extreme - value >= 5) {
          anchor = extreme
          extreme = value
          direction = -1
        }
        if (direction === 0 && extreme - anchor >= 5) direction = 1
      } else if (direction > 0) {
        if (value >= extreme) extreme = value
        else if (extreme - value >= 5) {
          if (extreme - anchor >= 5) ascent += extreme - anchor
          anchor = extreme
          extreme = value
          direction = -1
        }
      } else {
        if (value <= extreme) extreme = value
        else if (value - extreme >= 5) {
          if (anchor - extreme >= 5) descent += anchor - extreme
          anchor = extreme
          extreme = value
          direction = 1
        }
      }
    }
    if (direction > 0 && extreme - anchor >= 5) ascent += extreme - anchor
    if (direction < 0 && anchor - extreme >= 5) descent += anchor - extreme
  }

  let min = Infinity, max = -Infinity
  for (const { elevation } of valid) {
    min = Math.min(min, elevation!)
    max = Math.max(max, elevation!)
  }
  return {
    ascent: Math.round(ascent),
    descent: Math.round(descent),
    start: profile[0].elevation === null ? null : Math.round(profile[0].elevation),
    end: profile.at(-1)!.elevation === null ? null : Math.round(profile.at(-1)!.elevation!),
    min: Math.round(min),
    max: Math.round(max),
    coverage: valid.length / profile.length,
  }
}

export function toGpx(route: Route) {
  const points = route.profile.map(({ point: [lng, lat], elevation }) =>
    elevation === null
      ? `<trkpt lat="${lat}" lon="${lng}"/>`
      : `<trkpt lat="${lat}" lon="${lng}"><ele>${Math.round(elevation)}</ele></trkpt>`).join('\n')
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Explore Cangshan" xmlns="http://www.topografix.com/GPX/1/1">
<metadata><desc>OpenStreetMap contributors, ODbL 1.0. Elevation produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved. Unverified walking route; check access and conditions.</desc></metadata>
<trk><name>Cangshan walk</name><trkseg>${points}</trkseg></trk></gpx>`
}
