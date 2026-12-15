import Pbf from 'pbf'

const cases = [
  null, [[3, 0]], [[0, 1]], [[3, 1]],
  [[1, 2]], null, [[0, 2]], [[3, 2]],
  [[2, 3]], [[0, 2]], null, [[1, 2]],
  [[1, 3]], [[0, 1]], [[3, 0]], null,
]

function vertex(index, x, y) {
  return { key: `p${index}`, x, y }
}

export function traceContour(grid, elevation) {
  const { width, height, values } = grid
  const segments = []
  const adjacency = new Map()
  const edges = [
    (x, y, v0, v1) => ({ key: `h${y}:${x}`, x1: x, y1: y, x2: x + 1, y2: y, a: v0, b: v1 }),
    (x, y, v1, v2) => ({ key: `v${y}:${x + 1}`, x1: x + 1, y1: y, x2: x + 1, y2: y + 1, a: v1, b: v2 }),
    (x, y, v3, v2) => ({ key: `h${y + 1}:${x}`, x1: x, y1: y + 1, x2: x + 1, y2: y + 1, a: v3, b: v2 }),
    (x, y, v0, v3) => ({ key: `v${y}:${x}`, x1: x, y1: y, x2: x, y2: y + 1, a: v0, b: v3 }),
  ]

  function intersection(edge) {
    const t = (elevation - edge.a) / (edge.b - edge.a)
    if (t <= 0) return vertex(edge.y1 * width + edge.x1, edge.x1, edge.y1)
    if (t >= 1) return vertex(edge.y2 * width + edge.x2, edge.x2, edge.y2)
    return {
      key: edge.key,
      x: edge.x1 + (edge.x2 - edge.x1) * t,
      y: edge.y1 + (edge.y2 - edge.y1) * t,
    }
  }

  function add(first, second) {
    const a = first()
    const b = second()
    if (a.key === b.key) return
    const index = segments.length
    segments.push({ a, b })
    for (const point of [a, b]) {
      const incident = adjacency.get(point.key) ?? []
      incident.push(index)
      adjacency.set(point.key, incident)
    }
  }

  for (let y = 0; y < height - 1; y++) {
    let i = y * width
    for (let x = 0; x < width - 1; x++, i++) {
      const v0 = values[i], v1 = values[i + 1], v2 = values[i + width + 1], v3 = values[i + width]
      if (v0 === -32768 || v1 === -32768 || v2 === -32768 || v3 === -32768) continue
      const mask = (v0 >= elevation ? 1 : 0) | (v1 >= elevation ? 2 : 0) |
        (v2 >= elevation ? 4 : 0) | (v3 >= elevation ? 8 : 0)
      if (mask === 0 || mask === 15) continue

      let pairs = cases[mask]
      if (mask === 5) {
        pairs = (v0 + v1 + v2 + v3) / 4 >= elevation ? [[0, 1], [2, 3]] : [[0, 3], [1, 2]]
      } else if (mask === 10) {
        pairs = (v0 + v1 + v2 + v3) / 4 >= elevation ? [[0, 3], [1, 2]] : [[0, 1], [2, 3]]
      }
      const crossing = new Array(4)
      for (const pair of pairs) {
        for (const edge of pair) {
          if (crossing[edge]) continue
          const endpoints = [
            [v0, v1], [v1, v2], [v3, v2], [v0, v3],
          ][edge]
          crossing[edge] = intersection(edges[edge](x, y, ...endpoints))
        }
        add(() => crossing[pair[0]], () => crossing[pair[1]])
      }
    }
  }

  const used = new Uint8Array(segments.length)
  const lines = []
  for (let seed = 0; seed < segments.length; seed++) {
    if (used[seed]) continue
    const segment = segments[seed]
    const aDegree = adjacency.get(segment.a.key).length
    const bDegree = adjacency.get(segment.b.key).length
    const start = aDegree === 1 ? segment.a : bDegree === 1 ? segment.b : segment.a
    const points = [start]
    let key = start.key
    for (;;) {
      const next = adjacency.get(key).find(index => !used[index])
      if (next === undefined) break
      used[next] = 1
      const edge = segments[next]
      const point = edge.a.key === key ? edge.b : edge.a
      points.push(point)
      key = point.key
      if (key === start.key) break
    }
    if (points.length > 1) lines.push({ elevation, points: points.map(({ x, y }) => [x, y]) })
  }
  return lines
}

function writeValue(value, pbf) {
  if (typeof value === 'boolean') pbf.writeBooleanField(7, value)
  else pbf.writeVarintField(4, value)
}

function zigzag(value) {
  return value < 0 ? -value * 2 - 1 : value * 2
}

function encodeFeature(feature, id, elevationIndex, elevationCount) {
  const pbf = new Pbf()
  pbf.writeVarintField(1, id)
  pbf.writePackedVarint(2, [0, elevationIndex, 1, elevationCount + (feature.elevation % 100 === 0 ? 1 : 0)])
  pbf.writeVarintField(3, 2)
  const geometry = [9]
  let previousX = 0, previousY = 0
  const [firstX, firstY] = feature.points[0]
  geometry.push(zigzag(firstX - previousX), zigzag(firstY - previousY))
  previousX = firstX
  previousY = firstY
  geometry.push(((feature.points.length - 1) << 3) | 2)
  for (let i = 1; i < feature.points.length; i++) {
    const [x, y] = feature.points[i]
    geometry.push(zigzag(x - previousX), zigzag(y - previousY))
    previousX = x
    previousY = y
  }
  pbf.writePackedVarint(4, geometry)
  return pbf.finish()
}

export function encodeTile(features, elevations) {
  const pbf = new Pbf()
  const layer = new Pbf()
  layer.writeVarintField(15, 2)
  layer.writeStringField(1, 'contours')
  for (const feature of features) {
    const elevationIndex = elevations.indexOf(feature.elevation)
    if (elevationIndex < 0) throw new Error(`Unexpected contour elevation ${feature.elevation}`)
    layer.writeBytesField(2, encodeFeature(feature, feature.id ?? 1, elevationIndex, elevations.length))
  }
  layer.writeStringField(3, 'elevation')
  layer.writeStringField(3, 'index')
  for (const elevation of elevations) layer.writeMessage(4, writeValue, elevation)
  layer.writeMessage(4, writeValue, false)
  layer.writeMessage(4, writeValue, true)
  layer.writeVarintField(5, 4096)
  pbf.writeBytesField(3, layer.finish())
  return pbf.finish()
}

const radians = Math.PI / 180
const extent = 4096
const buffer = 8

function mercator(point, zoom) {
  const count = 2 ** zoom
  const latitude = Math.max(-85.051129, Math.min(85.051129, point[1] * radians))
  return [
    (point[0] + 180) / 360 * count,
    (1 - Math.asinh(Math.tan(latitude)) / Math.PI) / 2 * count,
  ]
}

function clipSegment(a, b, left, top, right, bottom) {
  const dx = b[0] - a[0], dy = b[1] - a[1]
  let start = 0, end = 1
  const p = [-dx, dx, -dy, dy]
  const q = [a[0] - left, right - a[0], a[1] - top, bottom - a[1]]
  for (let i = 0; i < 4; i++) {
    if (p[i] === 0) {
      if (q[i] < 0) return null
      continue
    }
    const t = q[i] / p[i]
    if (p[i] < 0) {
      if (t > end) return null
      if (t > start) start = t
    } else {
      if (t < start) return null
      if (t < end) end = t
    }
  }
  return [
    [a[0] + start * dx, a[1] + start * dy],
    [a[0] + end * dx, a[1] + end * dy],
  ]
}

function simplify(points, tolerance = 8) {
  if (points.length <= 2) return points
  const keep = new Uint8Array(points.length)
  keep[0] = keep[points.length - 1] = 1
  const stack = [[0, points.length - 1]]
  const threshold = tolerance * tolerance
  while (stack.length) {
    const [first, last] = stack.pop()
    const [ax, ay] = points[first], [bx, by] = points[last]
    const dx = bx - ax, dy = by - ay
    let farthest = -1, distance = threshold
    for (let i = first + 1; i < last; i++) {
      const [x, y] = points[i]
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)))
      const gapX = x - (ax + t * dx), gapY = y - (ay + t * dy)
      const gap = gapX * gapX + gapY * gapY
      if (gap > distance) {
        distance = gap
        farthest = i
      }
    }
    if (farthest >= 0) {
      keep[farthest] = 1
      stack.push([first, farthest], [farthest, last])
    }
  }
  return points.filter((_, index) => keep[index])
}

function tileKey(x, y) {
  return `${x}/${y}`
}

function samePoint(a, b) {
  return a[0] === b[0] && a[1] === b[1]
}

export function addLineToTiles(line, grid, zoom, tiles, nextId) {
  const projected = line.points.map(([x, y]) => mercator([
    grid.west + x * grid.step,
    grid.north - y * grid.step,
  ], zoom))
  const count = 2 ** zoom
  const bufferTiles = buffer / extent
  const parts = new Map()
  for (let i = 0; i < projected.length - 1; i++) {
    const a = projected[i], b = projected[i + 1]
    const minX = Math.max(0, Math.floor(Math.min(a[0], b[0]) - bufferTiles))
    const maxX = Math.min(count - 1, Math.floor(Math.max(a[0], b[0]) + bufferTiles))
    const minY = Math.max(0, Math.floor(Math.min(a[1], b[1]) - bufferTiles))
    const maxY = Math.min(count - 1, Math.floor(Math.max(a[1], b[1]) + bufferTiles))
    for (let x = minX; x <= maxX; x++) for (let y = minY; y <= maxY; y++) {
      const clipped = clipSegment(a, b, x - bufferTiles, y - bufferTiles, x + 1 + bufferTiles, y + 1 + bufferTiles)
      if (!clipped) continue
      const local = clipped.map(([px, py]) => [
        Math.round((px - x) * extent),
        Math.round((py - y) * extent),
      ])
      if (samePoint(local[0], local[1])) continue
      const key = tileKey(x, y)
      let tile = parts.get(key)
      if (!tile) parts.set(key, tile = { lines: [], current: null, previous: -2 })
      if (tile.previous !== i - 1 || !tile.current || !samePoint(tile.current.at(-1), local[0])) {
        tile.current = [local[0], local[1]]
        tile.lines.push(tile.current)
      } else if (!samePoint(tile.current.at(-1), local[1])) {
        tile.current.push(local[1])
      }
      tile.previous = i
    }
  }

  for (const [key, tile] of parts) {
    for (const points of tile.lines) {
      const simplified = simplify(points)
      if (simplified.length < 2) continue
      const [x, y] = key.split('/').map(Number)
      const features = tiles.get(key) ?? []
      features.push({ id: nextId.value++, elevation: line.elevation, points: simplified })
      tiles.set(key, features)
    }
  }
}
