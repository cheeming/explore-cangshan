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
export type TrailLandmark = { name: string; point: Point; kind?: string }
type RouteChoice = { route: Route; landmarks: string[]; spur?: number }
export type TrailheadRoute = RouteChoice & { start: Point; alternatives: RouteChoice[] }
type ClassifiedChoice = RouteChoice & { viaPeaks: string[] }
export type HikingApproach = ClassifiedChoice & { start: Point; alternatives: ClassifiedChoice[] }
export type TrailheadResult = { routes: TrailheadRoute[] }
type HikingFilters = {
  includePermitWays?: boolean
  includeDemandingHiking?: boolean
  includeAlpineHiking?: boolean
  includePoorVisibility?: boolean
}
export type TrailheadOptions = HikingFilters & { landmarks?: TrailLandmark[] }

const profile: Record<string, [number, keyof Route['breakdown']]> = {
  footway: [1, 'paths'], path: [1, 'paths'], steps: [1.1, 'paths'], pedestrian: [1.1, 'paths'],
  track: [1.2, 'tracks'], bridleway: [1.3, 'paths'], cycleway: [1.4, 'paths'],
  living_street: [1.5, 'roads'], residential: [1.8, 'roads'], service: [2, 'roads'],
  unclassified: [2, 'roads'], tertiary: [3, 'roads'], secondary: [5, 'roads'], primary: [8, 'roads'],
}
const snapLimit = 150
const peakProximityLimit = 500
const rad = Math.PI / 180
export const highElevationRoadThreshold = 2_100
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
  options: Required<HikingFilters>,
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

function segmentProjection(a: NetworkNode, b: NetworkNode, point: Point, scale: number) {
  const dx = (b[0] - a[0]) * scale, dy = b[1] - a[1]
  const length2 = dx * dx + dy * dy
  if (!length2) return null
  const fraction = Math.max(0, Math.min(1,
    ((point[0] - a[0]) * scale * dx + (point[1] - a[1]) * dy) / length2,
  ))
  const projected: Point = [a[0] + (b[0] - a[0]) * fraction, a[1] + dy * fraction]
  return { fraction, projected, offset: metres(projected, point) }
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
    const match = segmentProjection(a, b, point, scale)
    if (match && match.offset < offset) {
      best = i
      offset = match.offset
      projected = match.projected
      fraction = match.fraction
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
  options: Required<HikingFilters>,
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

    const match = segmentProjection(nodes[a], nodes[b], peak, scale)
    if (!match || match.offset > peakProximityLimit) continue
    const { fraction, projected: point, offset } = match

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

function requiresPermit(edge: Edge, from: number) {
  return Boolean((edge[4] ?? 0) & (from === edge[0] ? 1 : 2))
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
    const edge = edges[edgeIds[i]]
    const [, , kind, , , sacScale, trailVisibility] = edge
    const fromId = ids[i], toId = ids[i + 1]
    usesPermitWays ||= requiresPermit(edge, fromId)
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
const maximumLowRoadShare = 0.1
const roadHeavyShare = 0.2
const preferredStartMin = 2_000
const preferredStartMax = 2_050
const trailheadClusterRadius = 300
const summitSectionElevationDepth = 700
const minimumSummitSectionLength = 500
const maximumRouteOverlap = 0.75
const maximumTrailheads = 10
const nearestSummitTargetTolerance = 5
export const passingPeakRadius = 60
const peakSeparation = 150
const landmarkRadius = 60
const minimumDifferentTrail = 500
const maximumVariantRatio = 1.25
const minimumSharedFinish = 0.25
const maximumAlternatives = 2

function closestPass(route: Route, point: Point, radius: number) {
  const scale = Math.cos(point[1] * rad)
  const dy = radius / 110_000, dx = dy / scale
  let closest = Infinity, along = 0
  for (let i = 1; i < route.profile.length; i++) {
    const a = route.profile[i - 1], b = route.profile[i]
    if (Math.min(a.point[1], b.point[1]) > point[1] + dy || Math.max(a.point[1], b.point[1]) < point[1] - dy ||
      Math.min(a.point[0], b.point[0]) > point[0] + dx || Math.max(a.point[0], b.point[0]) < point[0] - dx) continue
    const match = segmentProjection(a.point, b.point, point, scale)
    if (!match || match.offset >= closest) continue
    closest = match.offset
    along = a.distance + (b.distance - a.distance) * match.fraction
  }
  return { closest, along }
}

function passedLandmarks(route: Route, landmarks: TrailLandmark[]) {
  const passes = landmarks.flatMap(({ name, point }) => {
    const { closest, along } = closestPass(route, point, landmarkRadius)
    return closest <= landmarkRadius ? [{ name, along }] : []
  })
  return [...new Set(passes.sort((a, b) => a.along - b.along).map(pass => pass.name))]
}

export function classifyApproaches(
  routes: TrailheadRoute[],
  destination: Point,
  peaks: { name?: string; lng: number; lat: number }[],
): HikingApproach[] {
  const nearby = peaks.flatMap(({ name, lng, lat }) => {
    if (!name) return []
    const point: Point = [lng, lat]
    const distance = metres(point, destination)
    // Ignore secondary markers in the destination's summit area.
    if (distance < peakSeparation || distance > maximumTrailDistance + peakProximityLimit + passingPeakRadius) return []
    return [{ name, point }]
  })
  function classify({ route, landmarks, spur }: RouteChoice): ClassifiedChoice {
    const { distance } = route
    const passes = nearby.flatMap(({ name, point }) => {
      const { closest, along } = closestPass(route, point, passingPeakRadius)
      if (closest > passingPeakRadius || along < peakSeparation || distance - along < peakSeparation) return []
      return [{ name, along }]
    })
    const viaPeaks = passes.sort((a, b) => a.along - b.along).map(pass => pass.name)
    return { route, landmarks, spur, viaPeaks }
  }
  return routes.map(approach => ({
    ...classify(approach), start: approach.start, alternatives: approach.alternatives.map(classify),
  })).sort((a, b) => Number(a.viaPeaks.length > 0) - Number(b.viaPeaks.length > 0))
}

export function findTrailheadRoutes(
  network: Network,
  peak: Point,
  options: TrailheadOptions = {},
): TrailheadResult {
  const nodes = network.nodes.slice()
  const edges = network.edges.slice()
  const routeOptions: Required<HikingFilters> = {
    includePermitWays: options.includePermitWays ?? false,
    includeDemandingHiking: options.includeDemandingHiking ?? true,
    includeAlpineHiking: options.includeAlpineHiking ?? true,
    includePoorVisibility: options.includePoorVisibility ?? true,
  }
  const targetOffsets = nearbyTrailTargets(
    nodes, edges, peak, routeOptions.includePermitWays, routeOptions,
  )
  if (!targetOffsets.size) return { routes: [] }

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
  const roadDistances = new Float64Array(nodes.length)
  const lowRoadDistances = new Float64Array(nodes.length)
  const needsPermit = new Uint8Array(nodes.length)
  const nextNode = new Int32Array(nodes.length).fill(-1)
  const nextEdge = new Int32Array(nodes.length).fill(-1)
  const targetNode = new Int32Array(nodes.length).fill(-1)
  // Keep near-summit snaps equivalent, then try fallback points nearest first.
  // Seeding every fallback at once would favor a shorter walk over a smaller gap.
  const targets = [...targetOffsets].sort((a, b) => a[1] - b[1])
  const candidates: number[] = []
  const visited: number[] = []
  for (let i = 0; i < targets.length && !candidates.length;) {
    // Reuse the graph and reset only nodes reached in the last search.
    for (const id of visited) costs[id] = Infinity
    visited.length = 0
    const queue = new TinyQueue<{ id: number; cost: number }>([], (a, b) => a.cost - b.cost)
    const limit = targets[i][1] + (i === 0 ? nearestSummitTargetTolerance : 0)
    while (i < targets.length && targets[i][1] <= limit) {
      const [id] = targets[i++]
      costs[id] = distances[id] = roadDistances[id] = lowRoadDistances[id] = 0
      needsPermit[id] = 0
      targetNode[id] = id
      queue.push({ id, cost: 0 })
    }
    while (queue.length) {
      const current = queue.pop()!
      const id = current.id
      if (current.cost !== costs[id]) continue
      visited.push(id)
      const flags = incidentKinds[id]
      // Score the actual trail entrance, not an earlier junction on its access road.
      if ((flags & roadKind) && distances[id] > 0 && edgeKinds[nextEdge[id]] !== roadKind &&
        lowRoadDistances[id] / distances[id] <= maximumLowRoadShare + 1e-9 &&
        metres(nodes[id], peak) <= trailheadRadius) {
        candidates.push(id)
      }
      for (let arc = head[id]; arc !== -1; arc = nextArc[arc]) {
        const from = predecessor[arc]
        const edge = arcEdge[arc]
        const distance = lengths[edge]
        if (distances[id] + distance > maximumTrailDistance) continue
        const candidate = current.cost + distance * profile[edges[edge][2]][0]
        if (candidate >= costs[from]) continue
        costs[from] = candidate
        distances[from] = distances[id] + distance
        const road = edgeKinds[edge] === roadKind ? distance : 0
        const exempt = road ? roadDistanceAboveElevation(road, nodes[from][2], nodes[id][2]) : 0
        roadDistances[from] = roadDistances[id] + road
        lowRoadDistances[from] = lowRoadDistances[id] + road - exempt
        needsPermit[from] = needsPermit[id] || Number(requiresPermit(edges[edge], from))
        nextNode[from] = id
        nextEdge[from] = edge
        targetNode[from] = targetNode[id]
        queue.push({ id: from, cost: candidate })
      }
    }
  }

  const elevationBand = (id: number) => {
    const height = nodes[id][2]
    if (typeof height !== 'number' || !Number.isFinite(height)) return Infinity
    const gap = Math.max(0, preferredStartMin - height, height - preferredStartMax)
    return Math.ceil(gap / 50)
  }
  // Mountain roads are allowed, but a road-heavy variant should not displace
  // a mostly off-road climb just because it starts in the preferred band.
  const roadHeavy = (id: number) => Number(roadDistances[id] / distances[id] > roadHeavyShare + 1e-9)
  candidates.sort((a, b) =>
    roadHeavy(a) - roadHeavy(b) ||
    Number(elevationBand(a) > 0) - Number(elevationBand(b) > 0) ||
    roadComponentSizes[findRoadRoot(b)] - roadComponentSizes[findRoadRoot(a)] ||
    elevationBand(a) - elevationBand(b) ||
    needsPermit[a] - needsPermit[b] ||
    roadDistances[a] - roadDistances[b] ||
    distances[b] - distances[a] ||
    costs[a] - costs[b] || a - b)

  const routes: TrailheadRoute[] = []
  const startIds: number[] = []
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
      landmarks: [],
      alternatives: [],
    })
    startIds.push(startId)
    selectedStarts.push(start)
    selectedEdges.push(edgeSet)
    selectedEndElevations.push(endElevation)
    if (routes.length >= maximumTrailheads) break
  }
  if (routes.length && options.landmarks?.length) {
    addLandmarkAlternatives(routes, options.landmarks, peak, {
      nodes, edges, visited, head, nextArc, predecessor, arcEdge, lengths, edgeKinds, roadKind,
      startIds, selectedEdges, distances, costs, targetNode, nextNode, nextEdge,
    })
  }
  return { routes }
}

type SummitSearch = Network & {
  visited: number[]; head: Int32Array; nextArc: Int32Array; predecessor: Int32Array; arcEdge: Int32Array
  lengths: Float64Array; edgeKinds: Uint8Array; roadKind: number
  startIds: number[]; selectedEdges: Set<number>[]; distances: Float64Array; costs: Float64Array
  targetNode: Int32Array; nextNode: Int32Array; nextEdge: Int32Array
}

function addLandmarkAlternatives(
  routes: TrailheadRoute[], places: TrailLandmark[], peak: Point, search: SummitSearch,
) {
  const {
    nodes, edges, visited, head, nextArc, predecessor, arcEdge, lengths, edgeKinds, roadKind,
    startIds, selectedEdges, distances, costs, targetNode, nextNode, nextEdge,
  } = search
  const landmarks = places.filter(({ point }) =>
    metres(point, peak) <= maximumTrailDistance + peakProximityLimit + landmarkRadius)
  for (const approach of routes) approach.landmarks = passedLandmarks(approach.route, landmarks)
  if (!landmarks.length || routes.length === maximumTrailheads) return

  // Index only the reachable samples, in latitude strips slightly wider than
  // the landmark radius. This keeps lookup local even in densely mapped towns.
  const strip = (lat: number) => Math.floor(lat * 110_000 / landmarkRadius)
  const byLatitude = new Map<number, number[]>()
  for (const id of visited) {
    const key = strip(nodes[id][1])
    const row = byLatitude.get(key)
    if (row) row.push(id)
    else byLatitude.set(key, [id])
  }

  // Each landmark uses the existing summit tree for the upper leg. Search backwards
  // for a different lower leg, excluding the upper leg so a spur cannot produce
  // an out-and-back. Both searches use exactly the same permitted, directed arcs.
  type Variant = { route: Route; edges: Set<number>; cost: number }
  const variants = routes.map((): Variant[] => [])
  const caveVisits = new Map<number, { via: number; choice: RouteChoice }>()
  const searched = new Set<number>()
  for (const { point, kind } of landmarks) {
    const cave = kind === 'cave_entrance'
    const nearby = startIds.filter((start, i) => {
      const route = routes[i].route
      const limit = Math.min(maximumTrailDistance, route.distance * maximumVariantRatio)
      const fromStart = metres(nodes[start], point)
      if (fromStart < 150 || fromStart + metres(point, nodes[targetNode[start]]) > limit + 2 * landmarkRadius) return false
      const { closest } = closestPass(route, point, 1_500)
      return cave ? closest <= 300 : closest > landmarkRadius && closest <= 1_500
    })
    if (!nearby.length) continue

    // The prepared network samples every way at most 30 m apart. A landmark
    // selects an existing reachable sample, never a synthetic link to the POI.
    let via = -1, gap = Infinity
    const row = strip(point[1])
    for (let key = row - 1; key <= row + 1; key++) {
      for (const id of byLatitude.get(key) ?? []) {
        const offset = metres(nodes[id], point)
        if (offset < gap) { via = id; gap = offset }
      }
    }
    if (cave) {
      if (gap <= 20) for (const start of nearby) addCaveSpur(start, via, point, gap)
      continue
    }
    if (gap > landmarkRadius || searched.has(via)) continue
    searched.add(via)
    const end = targetNode[via]
    const remaining = new Set(nearby.filter(start => targetNode[start] === end &&
      distances[via] < distances[start] &&
      metres(nodes[start], nodes[via]) + distances[via] <= Math.min(maximumTrailDistance, distances[start] * maximumVariantRatio)))
    if (!remaining.size) continue
    const suffix = [via], suffixEdges: number[] = []
    for (let id = via; id !== end; id = nextNode[id]) {
      suffixEdges.push(nextEdge[id])
      suffix.push(nextNode[id])
    }
    const blocked = new Set(suffix)
    const queue = new TinyQueue([{ id: via, cost: 0 }], (a, b) => a.cost - b.cost)
    const steps = new Map([[via, { cost: 0, distance: distances[via], next: -1, edge: -1 }]])
    while (queue.length && remaining.size) {
      const { id, cost } = queue.pop()!
      const step = steps.get(id)!
      if (step.cost !== cost) continue
      if (remaining.delete(id)) {
        const index = startIds.indexOf(id)
        const prefix: number[] = [], prefixEdges: number[] = []
        for (let at = id; at !== via;) {
          const link = steps.get(at)!
          prefix.push(at)
          prefixEdges.push(link.edge)
          at = link.next
        }
        const path = [...prefixEdges, ...suffixEdges]
        const unique = new Set(path)
        const primary = selectedEdges[index]
        let sharedFinish = 0
        for (let j = path.length - 1; j >= 0 && primary.has(path[j]); j--) sharedFinish += lengths[path[j]]
        if (step.distance <= distances[id] * maximumVariantRatio &&
          sharedFinish >= distances[id] * minimumSharedFinish &&
          differentTrail(unique, primary) && differentTrail(primary, unique)) {
          const route = routeFromPath(nodes, edges, [...prefix, ...suffix], path, [0, routes[index].route.offsets[1]])
          const counted = route.breakdown.roads - route.highElevationRoadDistance
          if (counted / route.distance <= maximumLowRoadShare + 1e-9) {
            variants[index].push({ route, edges: unique, cost: cost + costs[via] })
          }
        }
      }
      for (let arc = head[id]; arc !== -1; arc = nextArc[arc]) {
        const from = predecessor[arc], edge = arcEdge[arc]
        if (blocked.has(from) || (remaining.has(from) && edgeKinds[edge] === roadKind)) continue
        const distance = step.distance + lengths[edge]
        if (distance > maximumTrailDistance) continue
        const candidate = cost + lengths[edge] * profile[edges[edge][2]][0]
        if (candidate >= (steps.get(from)?.cost ?? Infinity)) continue
        steps.set(from, { cost: candidate, distance, next: id, edge })
        queue.push({ id: from, cost: candidate })
      }
    }
  }

  // A short cave visit is explicitly an out-and-back, not a second through trail.
  // Follow the summit tree to the first shared junction and verify the opposite
  // direction on every edge before inserting the return trip into the walk.
  function addCaveSpur(start: number, via: number, point: Point, gap: number) {
    const index = startIds.indexOf(start)
    const primary = routes[index]
    if (targetNode[start] !== targetNode[via] || closestPass(primary.route, point, 300).closest <= gap + 10) return
    const branch: number[] = [], links: number[] = []
    let junction = via, length = 0
    while (!selectedEdges[index].has(nextEdge[junction])) {
      const edge = nextEdge[junction]
      if (edge < 0 || edgeKinds[edge] === roadKind) return
      length += lengths[edge]
      if (length > 300) return
      let arc = head[junction]
      while (arc !== -1 && arcEdge[arc] !== edge) arc = nextArc[arc]
      if (arc === -1) return
      branch.push(junction)
      links.push(edge)
      junction = nextNode[junction]
    }
    const spur = length * 2
    if (!spur || junction === start || distances[start] + spur >
      Math.min(maximumTrailDistance, distances[start] * maximumVariantRatio)) return
    // Nearby entrances can share a spur. Keep the walk that reaches both.
    const existing = caveVisits.get(index)
    if (existing && !branch.includes(existing.via)) return
    const ids: number[] = [], path: number[] = []
    for (let id = start; id !== targetNode[start]; id = nextNode[id]) {
      if (id === junction) {
        ids.push(id, ...branch.slice().reverse(), ...branch.slice(1))
        path.push(...links.slice().reverse(), ...links)
      }
      ids.push(id)
      path.push(nextEdge[id])
    }
    ids.push(targetNode[start])
    const route = routeFromPath(nodes, edges, ids, path, primary.route.offsets)
    caveVisits.set(index, { via, choice: { route, spur, landmarks: passedLandmarks(route, landmarks) } })
  }

  function differentTrail(a: Set<number>, b: Set<number>) {
    let length = 0
    for (const edge of a) {
      if (edgeKinds[edge] !== roadKind && !b.has(edge)) length += lengths[edge]
      if (length >= minimumDifferentTrail) return true
    }
    return false
  }

  // Share the result budget across trailheads before offering a second variant.
  const chosen = routes.map((): Set<number>[] => [])
  const heavy = ({ route }: Variant) => Number(route.breakdown.roads > route.distance * roadHeavyShare)
  for (const group of variants) group.sort((a, b) => heavy(a) - heavy(b) ||
    a.route.distance - b.route.distance || a.cost - b.cost)
  let total = routes.length
  for (let round = 0; round < maximumAlternatives; round++) {
    for (const [i, group] of variants.entries()) {
      if (total >= maximumTrailheads) return
      const visit = caveVisits.get(i)
      if (round === 0 && visit) {
        routes[i].alternatives.push(visit.choice)
        total++
        continue
      }
      for (const variant of group) {
        if (chosen[i].some(other => !differentTrail(variant.edges, other))) continue
        const names = passedLandmarks(variant.route, landmarks).filter(name => !routes[i].landmarks.includes(name))
        if (!names.length) continue
        routes[i].alternatives.push({ route: variant.route, landmarks: names })
        chosen[i].push(variant.edges)
        total++
        break
      }
    }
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
