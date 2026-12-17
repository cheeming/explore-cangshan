import {
  findRoute, findTrailheadRoutes, type Network, type Point, type TrailheadOptions,
} from './routing'

type Request =
  | { id: number; type: 'route'; start: Point; end: Point }
  | { id: number; type: 'trailheads'; peak: Point; options: TrailheadOptions }

async function loadNetwork(id: number) {
  const response = await fetch(`${location.origin}${import.meta.env.BASE_URL}maps/cangshan-routing.bin`)
  if (!response.ok || !response.body) throw new Error('Routing network unavailable')
  const contentLength = Number(response.headers.get('content-length'))
  const total = Number.isFinite(contentLength) && contentLength > 0 ? contentLength : undefined
  let loaded = 0
  const measured = response.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      loaded += chunk.byteLength
      self.postMessage({ id, progress: { loaded, total } })
      controller.enqueue(chunk)
    },
  }))
  const decompressor = new DecompressionStream('gzip') as unknown as TransformStream<Uint8Array, Uint8Array>
  const data = measured.pipeThrough(decompressor)
  return await new Response(data).json() as Network
}

let network: Promise<Network> | undefined
self.onmessage = async ({ data }: MessageEvent<Request>) => {
  try {
    network ??= loadNetwork(data.id)
    const graph = await network
    const result = data.type === 'route'
      ? findRoute(graph, data.start, data.end)
      : findTrailheadRoutes(graph, data.peak, data.options)
    self.postMessage({ id: data.id, result })
  } catch (error) {
    console.error(error)
    network = undefined
    self.postMessage({ id: data.id, result: { error: 'Could not load the walking network. Check your connection and try again.' } })
  }
}
