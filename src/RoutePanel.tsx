import { useEffect, useRef, useState } from 'react'
import { LngLatBounds, Marker, type Map, type GeoJSONSource } from 'maplibre-gl'
import { ArrowDownUp, ChevronDown, ChevronUp, Download, Footprints, X } from 'lucide-react'
import { category, type Place } from './places'
import { ElevationProfile } from './ElevationProfile'
import { toGpx, type ProfilePoint, type Route, type RouteResult } from './routing'

export type Endpoints = { map: Map; start?: Place; end?: Place }
type Props = { endpoints: Endpoints; onChange: (points: Endpoints | null) => void; hidden: boolean }

function download(route: Route) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([toGpx(route)], { type: 'application/gpx+xml' }))
  link.download = 'cangshan-walk.gpx'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}

export function RoutePanel({ endpoints, onChange, hidden }: Props) {
  const { map, start, end } = endpoints
  const worker = useRef<Worker | null>(null)
  const serial = useRef(0)
  const elevationMarker = useRef<Marker | null>(null)
  const [result, setResult] = useState<RouteResult | null>(null)
  const [selectedProfilePoint, setSelectedProfilePoint] = useState<ProfilePoint | null>(null)
  const [profileCollapsed, setProfileCollapsed] = useState(false)
  const route = result && 'route' in result ? result.route : null
  const paths = route ? Math.round(100 * route.breakdown.paths / route.distance) : 0
  const roads = route ? Math.round(100 * route.breakdown.roads / route.distance) : 0

  useEffect(() => () => worker.current?.terminate(), [])
  useEffect(() => () => { elevationMarker.current?.remove() }, [])

  useEffect(() => {
    setSelectedProfilePoint(null)
    setProfileCollapsed(false)
  }, [route])

  useEffect(() => {
    setResult(null)
    if (!start || !end) return
    if (start.lng === end.lng && start.lat === end.lat) {
      setResult({ error: 'Choose two different places.' })
      return
    }
    const id = ++serial.current
    const router = worker.current ??= new Worker(new URL('./routing.worker.ts', import.meta.url), { type: 'module' })
    router.onmessage = ({ data }) => {
      if (data.id === id) setResult(data.result)
    }
    router.onerror = () => {
      worker.current = null
      router.terminate()
      setResult({ error: 'Routing unavailable. Try again.' })
    }
    router.postMessage({ id, start: [start.lng, start.lat], end: [end.lng, end.lat] })
    return () => { router.onmessage = null }
  }, [start, end])

  useEffect(() => {
    const markers: Marker[] = []
    for (const [i, place] of [start, end].entries()) {
      if (!place) continue
      const badge = document.createElement('span')
      badge.className = i === 0 ? 'route-marker' : 'route-marker end'
      badge.textContent = i === 0 ? 'A' : 'B'
      badge.title = place.name ?? ''
      const position = route ? route.line[i === 0 ? 0 : route.line.length - 1] : place
      markers.push(new Marker({ element: badge }).setLngLat(position).addTo(map))
    }
    return () => markers.forEach(marker => marker.remove())
  }, [map, start, end, route])

  useEffect(() => {
    if (!route) return
    const source = map.getSource<GeoJSONSource>('route')!
    source.setData({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: route.line } })
    const bounds = new LngLatBounds()
    for (const point of route.line) bounds.extend(point)
    const { clientWidth: width, clientHeight: height } = map.getContainer()
    const panelHeight = map.getContainer().parentElement?.querySelector('.route-panel')?.clientHeight || 265
    map.fitBounds(bounds, {
      padding: {
        top: Math.min(width <= 850 ? 155 : 100, height * 0.26),
        bottom: Math.min(panelHeight + 24, height * 0.72),
        left: 38, right: 80,
      },
      maxZoom: 17, duration: 650,
    })
    return () => { source.setData({ type: 'FeatureCollection', features: [] }) }
  }, [map, route, profileCollapsed])

  useEffect(() => {
    if (!route || !selectedProfilePoint) {
      elevationMarker.current?.remove()
      elevationMarker.current = null
      return
    }
    if (!elevationMarker.current) {
      const marker = document.createElement('span')
      marker.className = 'elevation-marker'
      marker.setAttribute('aria-hidden', 'true')
      elevationMarker.current = new Marker({ element: marker }).setLngLat(selectedProfilePoint.point).addTo(map)
      return
    }
    elevationMarker.current.setLngLat(selectedProfilePoint.point)
  }, [map, route, selectedProfilePoint])

  return <section className="route-panel panel" aria-label="Hiking route" hidden={hidden}>
    <div className="route-heading">
      <Footprints size={17} /> Hiking preferred
      <button title="Swap endpoints" aria-label="Swap endpoints" disabled={!start || !end}
        onClick={() => onChange({ map, start: end, end: start })}><ArrowDownUp size={17} /></button>
      <button title="Clear route" aria-label="Clear route" onClick={() => onChange(null)}><X size={19} /></button>
    </div>
    <div className="route-points">
      <span title={start?.name}>A · {start ? start.name || category(start.kind) : 'Choose start'}</span>
      <span title={end?.name}>B · {end ? end.name || category(end.kind) : 'Choose end'}</span>
    </div>
    <div role="status">
      {start && end && !result && 'Finding a walking route…'}
      {result && 'error' in result && <p>{result.error}</p>}
      {route && <>
        <div className="route-summary">
          <strong>{route.distance < 1000 ? `${Math.round(route.distance)} m` : `${(route.distance / 1000).toFixed(2)} km`}</strong>
          <button onClick={() => download(route)}><Download size={15} /> GPX</button>
        </div>
        {route.elevation && <div className="route-elevation">
          <div className="elevation-heading">
            <strong>Elevation profile</strong>
            <button title={profileCollapsed ? 'Show elevation profile' : 'Collapse elevation profile'}
              aria-label={profileCollapsed ? 'Show elevation profile' : 'Collapse elevation profile'}
              aria-expanded={!profileCollapsed} onClick={() => {
                setProfileCollapsed(value => !value)
                setSelectedProfilePoint(null)
              }}>
              {profileCollapsed ? <ChevronUp size={17} /> : <ChevronDown size={17} />}
            </button>
          </div>
          <div className="elevation-metrics" title="Approximate elevation estimates from Copernicus DEM GLO-30">
            <span><small>Ascent</small><strong>↑ ~{route.elevation.ascent.toLocaleString('en')} m</strong></span>
            <span><small>Descent</small><strong>↓ ~{route.elevation.descent.toLocaleString('en')} m</strong></span>
          </div>
          <p className="elevation-range">
            Start {route.elevation.start === null ? '—' : `~${route.elevation.start.toLocaleString('en')} m`}
            {' · '}End {route.elevation.end === null ? '—' : `~${route.elevation.end.toLocaleString('en')} m`}
            <br />Low ~{route.elevation.min.toLocaleString('en')} m · High ~{route.elevation.max.toLocaleString('en')} m
          </p>
          {!profileCollapsed && <>
            <ElevationProfile profile={route.profile} stats={route.elevation} onSelect={setSelectedProfilePoint} />
            <p className="elevation-attribution">
              Copernicus DEM estimates are approximate{route.elevation.coverage < 1 ? `; ${Math.round(route.elevation.coverage * 100)}% of samples covered` : ''}.
            </p>
          </>}
        </div>}
        {!route.elevation && <p>Elevation data unavailable for this route.</p>}
        <div className="route-points">
          <span>Paths {paths}%</span><span>Tracks {100 - paths - roads}%</span><span>Roads {roads}%</span>
        </div>
        <p>Path offsets: A {Math.round(route.offsets[0])} m, B {Math.round(route.offsets[1])} m. Not included in distance.</p>
        <p>Unverified route. Check trail access and conditions.</p>
      </>}
    </div>
  </section>
}
