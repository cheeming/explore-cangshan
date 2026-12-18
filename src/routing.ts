import TinyQueue from 'tinyqueue'

export type Point = [number, number] // longitude, latitude
type Edge = [
  number, number, string, boolean, number?, (string | null)?, (string | null)?,
] // from, to, highway, one-way on foot, permit bits, SAC scale, trail visibility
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
export type TrailCondition = {
  sacScale?: string
  trailVisibility?: string
  distance: number
}
export type Route = {
  line: Point[]
  distance: number
  offsets: [number, number]
  breakdown: { paths: number; tracks: number; roads: number }
  highElevationRoadDistance: number
  usesPermitWays: boolean
  trailConditions: TrailCondition[]
  profile: ProfilePoint[]
  elevation: ElevationStats | null
}
export type RouteResult = { route: Route } | { error: string }
export type TrailheadRoute = { start: Point; route: Route }
export type TrailheadResult = { routes: TrailheadRoute[] }
export type TrailheadOptions = {
  includePermitWays?: boolean
  includeDemandingHiking?: boolean
  includeAlpineHiking?: boolean
  includePoorVisibility?: boolean
}

const profile: Record<string, [number, keyof Route['breakdown']]> = {
  footway: [1, 'paths'], path: [1, 'paths'], steps: [1.1, 'paths'], pedestrian: [1.1, 'paths'],
  track: [1.2, 'tracks'], bridleway: [1.3, 'paths'], cycleway: [1.4, 'paths'],
  living_street: [1.5, 'roads'], residential: [1.8, 'roads'], service: [2, 'roads'],
  unclassified: [2, 'roads'], tertiary: [3, 'roads'], secondary: [5, 'roads'], primary: [8, 'roads'],
}
const snapLimit = 150
const peakProximityLimit = 500
const rad = Math.PI / 180
const highElevationRoadThreshold = 2_050
const technicalScales = new Set(['demanding_mountain_hiking', 'alpine_hiking'])
const poorVisibilityValues = new Set(['horrible', 'no'])

export function trailConditionLabel(condition: TrailCondition) {
  const labels: string[] = []
  if (condition.sacScale === 'demanding_mountain_hiking') labels.push('Demanding mountain hiking (T3)')
  if (condition.sacScale === 'alpine_hiking') labels.push('Alpine hiking (T4)')
  if (condition.trailVisibility === 'horrible') labels.push('Extremely poor visibility')
  if (condition.trailVisibility === 'no') labels.push('No trail visibility')
  return labels.join(' · ')
}

function edgeHasExcludedHikingConditions(edge: Edge) {
  return technicalScales.has(edge[5] ?? '') || poorVisibilityValues.has(edge[6] ?? '')
}

function edgeAllowedForTrailhead(
  edge: Edge,
  options: Required<TrailheadOptions>,
) {
  if (edge[5] === 'demanding_mountain_hiking' && !options.includeDemandingHiking) return false
  if (edge[5] === 'alpine_hiking' && !options.includeAlpineHiking) return false
  if (poorVisibilityValues.has(edge[6] ?? '') && !options.includePoorVisibility) return false
  return true
}

function metres(a: { 0: number; 1: number }, b: { 0: number; 1: number }) {
  const h = Math.sin((b[1] - a[1]) * rad / 2) ** 2 +
    Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * Math.sin((b[0] - a[0]) * rad / 2) ** 2
  return 12742000 * Math.asin(Math.sqrt(h))
}

function roadDistanceAboveElevation(
  distance: number,
  fromElevation: number | null | undefined,
  toElevation: number | null | undefined,
): number {
  if (typeof fromElevation !== 'number' || !Number.isFinite(fromElevation) ||
    typeof toElevation !== 'number' || !Number.isFinite(toElevation)) {
    return 0
  }
  const fromAbove = fromElevation > highElevationRoadThreshold
  const toAbove = toElevation > highElevationRoadThreshold
  if (fromAbove && toAbove) return distance
  if (!fromAbove && !toAbove) return 0

  // Interpolate the crossing for an accurate high-elevation road summary.
  const crossing = (highElevationRoadThreshold - fromElevation) / (toElevation - fromElevation)
  const aboveFraction = fromAbove ? crossing : 1 - crossing
  return distance * Math.max(0, Math.min(1, aboveFraction))
}

// Split a private copy of the nearest segment. A second snap can then land on
// either half of the same segment without losing its pedestrian direction.
function snap(nodes: NetworkNode[], edges: Edge[], point: Point) {
  const scale = Math.cos(point[1] * rad)
  const radius = snapLimit / 110000
  let best = -1, offset = Infinity, fraction = 0
  let projected = point
  for (let i = 0; i < edges.length; i++) {
    if (edgeHasExcludedHikingConditions(edges[i])) continue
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
  const [a, b, kind, oneWay, permissionMask = 0, sacScale, trailVisibility] = edges[best]
  if (fraction === 0 || fraction === 1) return { id: fraction === 0 ? a : b, offset }
  const startElevation = nodes[a][2]
  const endElevation = nodes[b][2]
  const elevation = Number.isFinite(startElevation) && Number.isFinite(endElevation)
    ? startElevation! + (endElevation! - startElevation!) * fraction : null
  const id = nodes.push([projected[0], projected[1], elevation]) - 1
  edges[best] = [a, id, kind, oneWay, permissionMask, sacScale, trailVisibility]
  edges.push([id, b, kind, oneWay, permissionMask, sacScale, trailVisibility])
  return { id, offset }
}

function nearbyTrailTargets(
  nodes: NetworkNode[],
  edges: Edge[],
  peak: Point,
  includePermitWays: boolean,
  options: Required<TrailheadOptions>,
) {
  const targets = new Map<number, number>()
  const scale = Math.cos(peak[1] * rad)
  const radius = peakProximityLimit / 110000
  const edgeCount = edges.length

  for (let i = 0; i < edgeCount; i++) {
    const [a, b, kind, oneWay, permissionMask = 0, sacScale, trailVisibility] = edges[i]
    if (profile[kind][1] === 'roads') continue
    if (!edgeAllowedForTrailhead(edges[i], options)) continue
    if (!includePermitWays) {
      const forwardAllowed = !(permissionMask & 1)
      const backwardAllowed = !oneWay && !(permissionMask & 2)
      if (!forwardAllowed && !backwardAllowed) continue
    }
    if (Math.min(nodes[a][1], nodes[b][1]) > peak[1] + radius ||
      Math.max(nodes[a][1], nodes[b][1]) < peak[1] - radius) continue

    const dx = (nodes[b][0] - nodes[a][0]) * scale
    const dy = nodes[b][1] - nodes[a][1]
    const length2 = dx * dx + dy * dy
    if (!length2) continue
    const fraction = Math.max(0, Math.min(1,
      ((peak[0] - nodes[a][0]) * scale * dx + (peak[1] - nodes[a][1]) * dy) / length2,
    ))
    const point: Point = [
      nodes[a][0] + (nodes[b][0] - nodes[a][0]) * fraction,
      nodes[a][1] + dy * fraction,
    ]
    const offset = metres(point, peak)
    if (offset > peakProximityLimit) continue

    let id: number
    if (fraction === 0 || fraction === 1) {
      id = fraction === 0 ? a : b
    } else {
      const startElevation = nodes[a][2]
      const endElevation = nodes[b][2]
      const elevation = Number.isFinite(startElevation) && Number.isFinite(endElevation)
        ? startElevation! + (endElevation! - startElevation!) * fraction : null
      id = nodes.push([point[0], point[1], elevation]) - 1
      edges[i] = [a, id, kind, oneWay, permissionMask, sacScale, trailVisibility]
      edges.push([id, b, kind, oneWay, permissionMask, sacScale, trailVisibility])
    }
    targets.set(id, Math.min(offset, targets.get(id) ?? Infinity))
  }

  return targets
}

function routeFromPath(
  nodes: NetworkNode[],
  edges: Edge[],
  ids: number[],
  edgeIds: number[],
  offsets: [number, number],
): Route {
  const breakdown = { paths: 0, tracks: 0, roads: 0 }
  let highElevationRoadDistance = 0
  let usesPermitWays = false
  const conditionDistances = new Map<string, TrailCondition>()
  const profileData: ProfilePoint[] = [{
    point: [nodes[ids[0]][0], nodes[ids[0]][1]],
    distance: 0,
    elevation: Number.isFinite(nodes[ids[0]][2]) ? nodes[ids[0]][2]! : null,
  }]
  let routeDistance = 0
  for (let i = 0; i < edgeIds.length; i++) {
    const kind = edges[edgeIds[i]][2]
    const [edgeFrom, edgeTo, , , permissionMask = 0] = edges[edgeIds[i]]
    const [, , , , , sacScale, trailVisibility] = edges[edgeIds[i]]
    const fromId = ids[i], toId = ids[i + 1]
    usesPermitWays ||= Boolean(permissionMask & (fromId === edgeFrom && toId === edgeTo ? 1 : 2))
    const segmentDistance = metres(nodes[fromId], nodes[toId])
    if (technicalScales.has(sacScale ?? '') || poorVisibilityValues.has(trailVisibility ?? '')) {
      const key = `${sacScale ?? ''}\u0000${trailVisibility ?? ''}`
      const condition = conditionDistances.get(key) ?? {
        ...(technicalScales.has(sacScale ?? '') ? { sacScale: sacScale! } : {}),
        ...(poorVisibilityValues.has(trailVisibility ?? '') ? { trailVisibility: trailVisibility! } : {}),
        distance: 0,
      }
      condition.distance += segmentDistance
      conditionDistances.set(key, condition)
    }
    breakdown[profile[kind][1]] += segmentDistance
    if (profile[kind][1] === 'roads') {
      highElevationRoadDistance += roadDistanceAboveElevation(
        segmentDistance, nodes[fromId][2], nodes[toId][2],
      )
    }
    routeDistance += segmentDistance
    profileData.push({
      point: [nodes[toId][0], nodes[toId][1]],
      distance: routeDistance,
      elevation: Number.isFinite(nodes[toId][2]) ? nodes[toId][2]! : null,
    })
  }
  const distance = breakdown.paths + breakdown.tracks + breakdown.roads
  return {
    line: profileData.map(sample => sample.point),
    distance,
    offsets,
    breakdown,
    highElevationRoadDistance,
    usesPermitWays,
    trailConditions: [...conditionDistances.values()],
    profile: profileData,
    elevation: summarizeElevation(profileData),
  }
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
    if (edgeHasExcludedHikingConditions(edges[i])) continue
    const [a, b, , oneWay, permissionMask = 0] = edges[i]
    if (!(permissionMask & 1)) {
      next[2 * i] = head[a]
      head[a] = 2 * i
    }
    if (!oneWay && !(permissionMask & 2)) {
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
  return { route: routeFromPath(nodes, edges, ids, arcs.map(arc => arc >> 1), [from.offset, to.offset]) }
}

const trailheadRadius = 15_000
const maximumTrailDistance = 12_000
const maximumRoadShare = 0.1
const trailheadClusterRadius = 300
const summitSectionElevationDepth = 700
const minimumSummitSectionLength = 500
const maximumRouteOverlap = 0.8
const maximumTrailheads = 10
const nearestSummitTargetTolerance = 5

export function findTrailheadRoutes(
  network: Network,
  peak: Point,
  options: TrailheadOptions = {},
): TrailheadResult {
  const nodes = network.nodes.slice()
  const edges = network.edges.slice()
  const routeOptions: Required<TrailheadOptions> = {
    includePermitWays: options.includePermitWays ?? false,
    includeDemandingHiking: options.includeDemandingHiking ?? true,
    includeAlpineHiking: options.includeAlpineHiking ?? true,
    includePoorVisibility: options.includePoorVisibility ?? true,
  }
  const targetOffsets = nearbyTrailTargets(
    nodes, edges, peak, routeOptions.includePermitWays, routeOptions,
  )
  if (!targetOffsets.size) return { routes: [] }

  const nearestOffset = Math.min(...targetOffsets.values())
  const nearestTargets = new Map([...targetOffsets].filter(([, offset]) =>
    offset <= nearestOffset + nearestSummitTargetTolerance,
  ))
  const nearestRoutes = findTrailheadRoutesToTargets(nodes, edges, peak, nearestTargets, routeOptions)
  return nearestRoutes.routes.length
    ? nearestRoutes
    : findTrailheadRoutesToTargets(nodes, edges, peak, targetOffsets, routeOptions)
}

function findTrailheadRoutesToTargets(
  nodes: NetworkNode[],
  edges: Edge[],
  peak: Point,
  targetOffsets: Map<number, number>,
  routeOptions: Required<TrailheadOptions>,
): TrailheadResult {
  // Search backwards from the summit, retaining the best known path from every
  // node to it. Reverse arcs preserve the walking direction of one-way ways.
  const head = new Int32Array(nodes.length).fill(-1)
  const nextArc = new Int32Array(edges.length * 2)
  const predecessor = new Int32Array(edges.length * 2)
  const arcEdge = new Int32Array(edges.length * 2)
  const lengths = new Float64Array(edges.length)
  const edgeKinds = new Uint8Array(edges.length)
  const incidentKinds = new Uint8Array(nodes.length)
  const roadParents = Int32Array.from({ length: nodes.length }, (_, id) => id)
  const roadComponentSizes = new Uint32Array(nodes.length).fill(1)
  let arcCount = 0
  const roadKind = 1, pathKind = 2, trackKind = 4

  function addReverseArc(at: number, from: number, edge: number) {
    predecessor[arcCount] = from
    arcEdge[arcCount] = edge
    nextArc[arcCount] = head[at]
    head[at] = arcCount++
  }

  function findRoadRoot(id: number): number {
    let root = id
    while (roadParents[root] !== root) root = roadParents[root]
    while (roadParents[id] !== id) {
      const parent = roadParents[id]
      roadParents[id] = root
      id = parent
    }
    return root
  }

  function joinRoadComponents(a: number, b: number) {
    let rootA = findRoadRoot(a), rootB = findRoadRoot(b)
    if (rootA === rootB) return
    if (roadComponentSizes[rootA] < roadComponentSizes[rootB]) [rootA, rootB] = [rootB, rootA]
    roadParents[rootB] = rootA
    roadComponentSizes[rootA] += roadComponentSizes[rootB]
  }

  for (let i = 0; i < edges.length; i++) {
    if (!edgeAllowedForTrailhead(edges[i], routeOptions)) continue
    const [a, b, kind, oneWay] = edges[i]
    lengths[i] = metres(nodes[a], nodes[b])
    const permissionMask = edges[i][4] ?? 0
    const category = profile[kind][1]
    const flag = kind === 'track' ? trackKind : category === 'paths' ? pathKind : roadKind
    edgeKinds[i] = flag
    const forwardAllowed = routeOptions.includePermitWays || !(permissionMask & 1)
    const backwardAllowed = !oneWay && (routeOptions.includePermitWays || !(permissionMask & 2))
    if (forwardAllowed || backwardAllowed) {
      incidentKinds[a] |= flag
      incidentKinds[b] |= flag
    }
    if (forwardAllowed) addReverseArc(b, a, i)
    if (backwardAllowed) addReverseArc(a, b, i)
    if (flag === roadKind && (forwardAllowed || backwardAllowed)) joinRoadComponents(a, b)
  }

  const costs = new Float64Array(nodes.length).fill(Infinity)
  const distances = new Float64Array(nodes.length)
  const pathDistances = new Float64Array(nodes.length)
  const trackDistances = new Float64Array(nodes.length)
  const roadDistances = new Float64Array(nodes.length)
  const nextNode = new Int32Array(nodes.length).fill(-1)
  const nextEdge = new Int32Array(nodes.length).fill(-1)
  const targetNode = new Int32Array(nodes.length).fill(-1)
  const queue = new TinyQueue<{ id: number; cost: number }>([], (a, b) => a.cost - b.cost)
  for (const id of targetOffsets.keys()) {
    costs[id] = 0
    targetNode[id] = id
    queue.push({ id, cost: 0 })
  }
  while (queue.length) {
    const current = queue.pop()!
    const id = current.id
    if (current.cost !== costs[id]) continue
    for (let arc = head[id]; arc !== -1; arc = nextArc[arc]) {
      const from = predecessor[arc]
      const edge = arcEdge[arc]
      const [,, kind] = edges[edge]
      const distance = lengths[edge]
      const candidate = current.cost + distance * profile[kind][0]
      if (candidate >= costs[from]) continue
      costs[from] = candidate
      distances[from] = distances[id] + distance
      pathDistances[from] = pathDistances[id] + (edgeKinds[edge] === pathKind ? distance : 0)
      trackDistances[from] = trackDistances[id] + (edgeKinds[edge] === trackKind ? distance : 0)
      roadDistances[from] = roadDistances[id] + (edgeKinds[edge] === roadKind ? distance : 0)
      nextNode[from] = id
      nextEdge[from] = edge
      targetNode[from] = targetNode[id]
      queue.push({ id: from, cost: candidate })
    }
  }

  const roadNetworkSizes = new Uint32Array(nodes.length)
  for (let id = 0; id < nodes.length; id++) {
    roadNetworkSizes[id] = roadComponentSizes[findRoadRoot(id)]
  }

  const latitudeRadius = trailheadRadius / 110_000
  const longitudeRadius = latitudeRadius / Math.max(0.1, Math.cos(peak[1] * rad))
  const candidates: number[] = []
  for (let id = 0; id < nodes.length; id++) {
    const flags = incidentKinds[id]
    if (!(flags & roadKind) || !(flags & (pathKind | trackKind))) continue
    const [lng, lat] = nodes[id]
    if (Math.abs(lat - peak[1]) > latitudeRadius || Math.abs(lng - peak[0]) > longitudeRadius) continue
    if (metres([lng, lat], peak) > trailheadRadius) continue
    if (!Number.isFinite(costs[id]) || distances[id] === 0 || distances[id] > maximumTrailDistance) continue
    if (roadDistances[id] / distances[id] > maximumRoadShare + 1e-9) continue
    candidates.push(id)
  }

  const elevation = (id: number) => {
    const value = nodes[id][2]
    return typeof value === 'number' && Number.isFinite(value) ? value : Infinity
  }
  // Prefer broad accessible road connections, then lower trailheads, so shared
  // paths start near practical access rather than at an isolated junction.
  candidates.sort((a, b) =>
    roadNetworkSizes[b] - roadNetworkSizes[a] ||
    elevation(a) - elevation(b) ||
    (pathDistances[b] + trackDistances[b]) - (pathDistances[a] + trackDistances[a]) ||
    roadDistances[a] - roadDistances[b] ||
    costs[a] - costs[b])

  const routes: TrailheadRoute[] = []
  const selectedStarts: Point[] = []
  const selectedEdges: Set<number>[] = []
  const selectedEndElevations: (number | null)[] = []

  function trailEdges(routeEdges: Set<number>) {
    return new Set([...routeEdges].filter(edge => edgeKinds[edge] === pathKind || edgeKinds[edge] === trackKind))
  }

  function trailEdgesAboveElevation(routeEdges: Set<number>, elevationFloor: number) {
    const result = new Set<number>()
    for (const edge of routeEdges) {
      if (edgeKinds[edge] !== pathKind && edgeKinds[edge] !== trackKind) continue
      const [from, to] = edges[edge]
      const fromElevation = nodes[from][2], toElevation = nodes[to][2]
      if (!Number.isFinite(fromElevation) || !Number.isFinite(toElevation)) continue
      if ((fromElevation! + toElevation!) / 2 >= elevationFloor) result.add(edge)
    }
    return result
  }

  function lengthOf(routeEdges: Set<number>) {
    let distance = 0
    for (const edge of routeEdges) distance += lengths[edge]
    return distance
  }
  for (const startId of candidates) {
    const start: Point = [nodes[startId][0], nodes[startId][1]]
    if (selectedStarts.some(point => metres(point, start) < trailheadClusterRadius)) continue

    const ids = [startId]
    const edgeIds: number[] = []
    let id = startId
    const endId = targetNode[startId]
    while (id !== endId && nextNode[id] >= 0) {
      edgeIds.push(nextEdge[id])
      id = nextNode[id]
      ids.push(id)
    }
    if (id !== endId || edgeIds.length === 0) continue

    const edgeSet = new Set(edgeIds)
    const endElevation = Number.isFinite(nodes[endId][2]) ? nodes[endId][2]! : null
    const shared = selectedEdges.reduce((maximum, selected, index) => {
      const selectedEndElevation = selectedEndElevations[index]
      const elevationFloor = endElevation !== null && selectedEndElevation !== null
        ? Math.min(endElevation, selectedEndElevation) - summitSectionElevationDepth
        : null
      const candidateMountain = elevationFloor === null
        ? new Set<number>() : trailEdgesAboveElevation(edgeSet, elevationFloor)
      const selectedMountain = elevationFloor === null
        ? new Set<number>() : trailEdgesAboveElevation(selected, elevationFloor)
      const hasUsableMountainSections =
        lengthOf(candidateMountain) >= minimumSummitSectionLength &&
        lengthOf(selectedMountain) >= minimumSummitSectionLength
      const candidateSection = hasUsableMountainSections
        ? candidateMountain : trailEdges(edgeSet)
      const selectedSection = hasUsableMountainSections
        ? selectedMountain : trailEdges(selected)
      let common = 0
      for (const edge of candidateSection) if (selectedSection.has(edge)) common += lengths[edge]
      const denominator = Math.min(lengthOf(candidateSection), lengthOf(selectedSection))
      return Math.max(maximum, denominator > 0 ? common / denominator : 0)
    }, 0)
    if (shared > maximumRouteOverlap) continue

    routes.push({
      start,
      route: routeFromPath(nodes, edges, ids, edgeIds, [0, targetOffsets.get(endId)!]),
    })
    selectedStarts.push(start)
    selectedEdges.push(edgeSet)
    selectedEndElevations.push(endElevation)
    if (routes.length >= maximumTrailheads) break
  }
  return { routes }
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
  const warnings = route.trailConditions.length
    ? ` Mapped trail conditions (unverified OSM tags): ${route.trailConditions
      .map(condition => `${trailConditionLabel(condition)} for ${Math.round(condition.distance)} m`).join('; ')}.`
    : ''
  const offsets = route.offsets.some(offset => offset > 0)
    ? ` Endpoint gaps are not included in this track (start offset ${Math.round(route.offsets[0])} m, end offset ${Math.round(route.offsets[1])} m).`
    : ''
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Explore Cangshan" xmlns="http://www.topografix.com/GPX/1/1">
<metadata><desc>OpenStreetMap contributors, ODbL 1.0. Elevation produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved. Unverified walking route; check access and conditions.${warnings}${offsets}</desc></metadata>
<trk><name>Cangshan walk</name><trkseg>${points}</trkseg></trk></gpx>`
}
