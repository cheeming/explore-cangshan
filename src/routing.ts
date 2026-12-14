import TinyQueue from 'tinyqueue'

export type Point = [number, number] // longitude, latitude
type Edge = [number, number, string, boolean] // from, to, highway, one-way on foot
export type Network = { nodes: Point[]; edges: Edge[] }
export type Route = {
  line: Point[]
  distance: number
  offsets: [number, number]
  breakdown: { paths: number; tracks: number; roads: number }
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

function metres(a: Point, b: Point) {
  const h = Math.sin((b[1] - a[1]) * rad / 2) ** 2 +
    Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * Math.sin((b[0] - a[0]) * rad / 2) ** 2
  return 12742000 * Math.asin(Math.sqrt(h))
}

// Split a private copy of the nearest segment. A second snap can then land on
// either half of the same segment without losing its pedestrian direction.
function snap(nodes: Point[], edges: Edge[], point: Point) {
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
  const id = nodes.push(projected) - 1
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

  const line = [nodes[to.id]]
  const breakdown = { paths: 0, tracks: 0, roads: 0 }
  let id = to.id
  while (id !== from.id) {
    const arc = previous[id]
    const [a, b, kind] = edges[arc >> 1]
    breakdown[profile[kind][1]] += metres(nodes[a], nodes[b])
    id = arc % 2 ? b : a
    line.push(nodes[id])
  }
  const distance = breakdown.paths + breakdown.tracks + breakdown.roads
  return { route: { line: line.reverse(), distance, offsets: [from.offset, to.offset], breakdown } }
}

export function toGpx(route: Route) {
  const points = route.line.map(([lng, lat]) => `<trkpt lat="${lat}" lon="${lng}"/>`).join('\n')
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Explore Cangshan" xmlns="http://www.topografix.com/GPX/1/1">
<metadata><desc>OSM contributors, ODbL. Unverified walking route; check access and conditions.</desc></metadata>
<trk><name>Cangshan walk</name><trkseg>${points}</trkseg></trk></gpx>`
}
