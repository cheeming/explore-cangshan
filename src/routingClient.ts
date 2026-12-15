import type { RouteResult, Point } from './routing'

export type RoutingProgress = { loaded: number; total?: number }
type Response = { id: number; result: RouteResult } | { id: number; progress: RoutingProgress }
type Pending = {
  resolve: (result: RouteResult) => void
  reject: (error: Error) => void
  onProgress?: (progress: RoutingProgress) => void
}

let worker: Worker | null = null
let idleTimer: ReturnType<typeof setTimeout> | undefined
let nextId = 0
const pending = new Map<number, Pending>()

function stopWorker() {
  if (idleTimer) clearTimeout(idleTimer)
  idleTimer = undefined
  worker?.terminate()
  worker = null
}

function scheduleStop() {
  if (idleTimer) clearTimeout(idleTimer)
  idleTimer = setTimeout(() => {
    if (pending.size === 0) stopWorker()
  }, 10 * 60 * 1000)
}

function getWorker() {
  if (worker) return worker
  const instance = new Worker(new URL('./routing.worker.ts', import.meta.url), { type: 'module' })
  worker = instance
  instance.onmessage = ({ data }: MessageEvent<Response>) => {
    const request = pending.get(data.id)
    if (!request) return
    if ('progress' in data) {
      request.onProgress?.(data.progress)
      return
    }
    pending.delete(data.id)
    request.resolve(data.result)
    if (pending.size === 0) scheduleStop()
  }
  instance.onerror = () => {
    const error = new Error('Routing unavailable. Try again.')
    for (const request of pending.values()) request.reject(error)
    pending.clear()
    stopWorker()
  }
  return instance
}

export function calculateRoute(start: Point, end: Point, onProgress?: (progress: RoutingProgress) => void) {
  if (idleTimer) clearTimeout(idleTimer)
  idleTimer = undefined
  const instance = getWorker()
  const id = ++nextId
  return new Promise<RouteResult>((resolve, reject) => {
    pending.set(id, { resolve, reject, onProgress })
    try {
      instance.postMessage({ id, start, end })
    } catch (error) {
      pending.delete(id)
      reject(error instanceof Error ? error : new Error(String(error)))
      if (pending.size === 0) scheduleStop()
    }
  })
}
