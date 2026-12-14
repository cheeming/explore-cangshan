import { findRoute, type Network, type Point } from './routing'

async function loadNetwork() {
  const response = await fetch(`${location.origin}${import.meta.env.BASE_URL}maps/cangshan-routing.bin`)
  if (!response.ok || !response.body) throw new Error('Routing network unavailable')
  const data = response.body.pipeThrough(new DecompressionStream('gzip'))
  return await new Response(data).json() as Network
}

let network: Promise<Network> | undefined
self.onmessage = async ({ data }: MessageEvent<{ id: number; start: Point; end: Point }>) => {
  try {
    network ??= loadNetwork()
    const result = findRoute(await network, data.start, data.end)
    self.postMessage({ id: data.id, result })
  } catch (error) {
    console.error(error)
    network = undefined
    self.postMessage({ id: data.id, result: { error: 'Could not load the walking network. Check your connection and try again.' } })
  }
}
