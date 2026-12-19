import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream, existsSync } from 'node:fs'
import { mkdir, rename, writeFile } from 'node:fs/promises'
import { gzipSync } from 'node:zlib'
import { readOsmPbf } from '@osmix/pbf'
import { accessible, permissionDirections, walkableWay } from './walking.mjs'
import { elevationFile, loadElevationGrid } from './elevation.mjs'
import region from '../src/config/region.json' with { type: 'json' }

const cache = '.map-cache/yunnan.osm.pbf'
const output = 'public/maps/cangshan-routing.bin'
const elevation = loadElevationGrid()
if (!elevation) throw new Error(`Missing ${elevationFile}. Run npm run prepare:elevation first.`)
await mkdir('.map-cache', { recursive: true })
await mkdir('public/maps', { recursive: true })
if (!existsSync(cache) || process.argv.includes('--refresh')) {
  const url = 'https://download.geofabrik.de/asia/china/yunnan/yunnan-latest.osm.pbf'
  console.log('Downloading Yunnan OSM data from Geofabrik...')
  const args = ['-fsSL', '--retry', '3']
  const checksum = execFileSync('curl', [...args, `${url}.md5`], { encoding: 'utf8' }).split(/\s+/)[0]
  execFileSync('curl', [...args, url, '-o', `${cache}.tmp`], { stdio: 'inherit' })
  const hash = createHash('md5')
  for await (const chunk of createReadStream(`${cache}.tmp`)) hash.update(chunk)
  if (hash.digest('hex') !== checksum) throw new Error('Geofabrik checksum mismatch. Retry preparation.')
  await rename(`${cache}.tmp`, cache)
}

console.log('Extracting walkable ways from the cached Yunnan map...')
const { blocks } = await readOsmPbf(createReadStream(cache))
const local = new Map()
const nodes = []
const edges = []
const decoder = new TextDecoder()
const rad = Math.PI / 180
function metres(a, b) {
  const h = Math.sin((b[1] - a[1]) * rad / 2) ** 2 +
    Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * Math.sin((b[0] - a[0]) * rad / 2) ** 2
  return 12742000 * Math.asin(Math.sqrt(h))
}
for await (const block of blocks) {
  const strings = block.stringtable.map(bytes => decoder.decode(bytes))
  const scale = block.granularity ?? 1e7
  function tags(item) {
    return Object.fromEntries(item.keys.map((key, i) => [strings[key], strings[item.vals[i]]]))
  }
  function keep(id, x, y, properties) {
    const lng = x / scale + (block.lon_offset ?? 0)
    const lat = y / scale + (block.lat_offset ?? 0)
    if (lng < region.west || lng > region.east || lat < region.south || lat > region.north) return
    if (properties && !accessible(properties, true)) return
    local.set(id, { lng, lat, permit: properties && permissionDirections(properties) !== 0 })
  }

  // Geofabrik orders nodes before ways. Dense node IDs, coordinates and way refs are delta encoded.
  for (const group of block.primitivegroup) {
    for (const node of group.nodes ?? []) keep(node.id, node.lon, node.lat, tags(node))
    const dense = group.dense
    if (dense) {
      let id = 0, x = 0, y = 0, cursor = 0
      for (let i = 0; i < dense.id.length; i++) {
        let properties
        while (dense.keys_vals[cursor]) {
          properties ??= Object.create(null)
          properties[strings[dense.keys_vals[cursor++]]] = strings[dense.keys_vals[cursor++]]
        }
        cursor++
        id += dense.id[i]
        x += dense.lon[i]
        y += dense.lat[i]
        keep(id, x, y, properties)
      }
    }
    for (const way of group.ways ?? []) {
      const t = tags(way)
      if (!walkableWay(t, true, true, true, true)) continue
      const direction = t['oneway:foot']
      const forward = direction !== '-1' && !['no', 'private'].includes(t['foot:forward'])
      const backward = !['yes', '1', 'true'].includes(direction) && !['no', 'private'].includes(t['foot:backward'])
      if (!forward && !backward) continue
      const permissionMask = permissionDirections(t)
      const wayPermissionMask = forward ? permissionMask
        : ((permissionMask & 1) ? 2 : 0) | ((permissionMask & 2) ? 1 : 0)
      let ref = 0, previous
      for (const delta of way.refs) {
        ref += delta
        const current = local.get(ref)
        if (previous && current && previous !== current) {
          // A permit gate restricts passage from either side, even on an otherwise public way.
          const edgePermissionMask = previous.permit || current.permit ? 3 : wayPermissionMask
          for (const node of [previous, current]) {
            node.index ??= nodes.push([node.lng, node.lat, elevation.sample(node.lng, node.lat)]) - 1
          }
          const a = previous.index, b = current.index
          const distance = metres(nodes[a], nodes[b])
          const divisions = Math.ceil(distance / 30)
          let last = a
          for (let j = 1; j < divisions; j++) {
            const fraction = j / divisions
            const lng = nodes[a][0] + (nodes[b][0] - nodes[a][0]) * fraction
            const lat = nodes[a][1] + (nodes[b][1] - nodes[a][1]) * fraction
            const next = nodes.push([lng, lat, elevation.sample(lng, lat)]) - 1
            edges.push([forward ? last : next, forward ? next : last, t.highway, !(forward && backward),
              edgePermissionMask, t.sac_scale ?? null, t.trail_visibility ?? null])
            last = next
          }
          edges.push([forward ? last : b, forward ? b : last, t.highway, !(forward && backward),
            edgePermissionMask, t.sac_scale ?? null, t.trail_visibility ?? null])
        }
        // Never join across a missing, blocked or out-of-bounds node.
        previous = current
      }
    }
  }
}
if (!edges.length) throw new Error('No walkable segments found in this region')
const graph = {
  nodes, edges,
  attribution: 'OpenStreetMap contributors, ODbL 1.0, via Geofabrik; produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018, provided under COPERNICUS by the European Union and ESA; all rights reserved.',
}
const bytes = gzipSync(JSON.stringify(graph))
await writeFile(`${output}.tmp`, bytes)
await rename(`${output}.tmp`, output)
const covered = nodes.reduce((count, node) => count + Number(node[2] !== null), 0)
console.log(`Wrote ${nodes.length} nodes, ${edges.length} segments, ${(100 * covered / nodes.length).toFixed(2)}% with elevation, ${bytes.length} bytes to ${output}`)
