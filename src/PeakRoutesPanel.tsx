import { useEffect, useRef, useState } from 'react'
import { LngLatBounds, Marker, type GeoJSONSource, type Map } from 'maplibre-gl'
import { ChevronDown, ChevronUp, Download, Footprints, X } from 'lucide-react'
import { ElevationProfile } from './ElevationProfile'
import { discoverTrailheadRoutes, type RoutingProgress } from './routingClient'
import {
  toGpx, trailConditionLabel, type ProfilePoint, type TrailheadRoute,
} from './routing'
import { steepnessSegments } from './steepness'
import type { Place } from './places'

const colors = ['#bd4b31', '#2867a2', '#27815c', '#8654a4', '#b77a20',
  '#267d83', '#bb4779', '#65752f', '#5a5caa', '#a35628']
const emptyFeatures = { type: 'FeatureCollection' as const, features: [] }

type Props = {
  map: Map
  peak: Place
  onClose: () => void
}

function distanceLabel(distance: number) {
  return distance < 1000 ? `${Math.round(distance)} m` : `${(distance / 1000).toFixed(1)} km`
}

function coordinates([lng, lat]: [number, number]) {
  return `${Math.abs(lat).toFixed(4)}° ${lat < 0 ? 'S' : 'N'}, ${Math.abs(lng).toFixed(4)}° ${lng < 0 ? 'W' : 'E'}`
}

function download(route: TrailheadRoute, index: number) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([toGpx(route.route)], { type: 'application/gpx+xml' }))
  link.download = `cangshan-peak-approach-${index + 1}.gpx`
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}

export function PeakRoutesPanel({ map, peak, onClose }: Props) {
  const [routes, setRoutes] = useState<TrailheadRoute[] | null>(null)
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null)
  const [minimized, setMinimized] = useState(false)
  const [includePermitWays, setIncludePermitWays] = useState(true)
  const [includeDemandingHiking, setIncludeDemandingHiking] = useState(true)
  const [includeAlpineHiking, setIncludeAlpineHiking] = useState(true)
  const [includePoorVisibility, setIncludePoorVisibility] = useState(true)
  const [progress, setProgress] = useState<RoutingProgress | null>(null)
  const [error, setError] = useState('')
  const [selectedProfilePoint, setSelectedProfilePoint] = useState<ProfilePoint | null>(null)
  const trailheadMarkers = useRef<{ marker: Marker; element: HTMLButtonElement }[]>([])
  const elevationMarker = useRef<Marker | null>(null)
  const selected = selectedIndex === null ? null : routes?.[selectedIndex] ?? null

  useEffect(() => {
    let current = true
    setRoutes(null)
    setSelectedIndex(null)
    setError('')
    setProgress(null)
    discoverTrailheadRoutes([peak.lng, peak.lat], {
      includePermitWays,
      includeDemandingHiking,
      includeAlpineHiking,
      includePoorVisibility,
    }, value => {
      if (current) setProgress(value)
    }).then(result => {
      if (!current) return
      setProgress(null)
      setRoutes(result.routes)
    }).catch(() => {
      if (!current) return
      setProgress(null)
      setError('Could not load the walking network. Check your connection and try again.')
    })
    return () => { current = false }
  }, [
    peak.lat, peak.lng, includePermitWays, includeDemandingHiking,
    includeAlpineHiking, includePoorVisibility,
  ])

  useEffect(() => {
    setSelectedProfilePoint(null)
  }, [selected])

  useEffect(() => {
    const source = map.getSource<GeoJSONSource>('peak-routes')
    if (!routes || !source) return
    source.setData({
      type: 'FeatureCollection',
      features: routes.flatMap(({ route }, index) => {
        const selected = selectedIndex === index
        const base = { color: colors[index], selected }
        if (!selected) return [{
          type: 'Feature' as const,
          properties: base,
          geometry: { type: 'LineString' as const, coordinates: route.line },
        }]
        const segments = steepnessSegments(route.profile, true)
        return segments.length
          ? segments.map(({ level, points }) => ({
            type: 'Feature' as const,
            properties: { ...base, steepness: level },
            geometry: { type: 'LineString' as const, coordinates: points.map(point => point.point) },
          }))
          : [{
            type: 'Feature' as const,
            properties: { ...base, steepness: 'unknown' },
            geometry: { type: 'LineString' as const, coordinates: route.line },
          }]
      }),
    })
    return () => { source.setData(emptyFeatures) }
  }, [map, routes, selectedIndex])

  useEffect(() => {
    if (!routes) return
    const markers = routes.map((route, index) => {
      const element = document.createElement('button')
      element.type = 'button'
      element.className = 'peak-trailhead-marker'
      element.textContent = String(index + 1)
      element.title = `Trailhead ${index + 1}`
      element.setAttribute('aria-label', `Select trailhead ${index + 1}`)
      element.style.backgroundColor = colors[index]
      element.addEventListener('click', event => {
        event.stopPropagation()
        setSelectedIndex(index)
      })
      const marker = new Marker({ element }).setLngLat(route.start).addTo(map)
      return { marker, element }
    })
    trailheadMarkers.current = markers
    return () => {
      markers.forEach(({ marker }) => marker.remove())
      trailheadMarkers.current = []
    }
  }, [map, routes])

  useEffect(() => {
    trailheadMarkers.current.forEach(({ element }, index) => {
      element.classList.toggle('selected', selectedIndex === index)
    })
  }, [routes, selectedIndex])

  useEffect(() => {
    if (!routes?.length) return
    const fitting = selected ? [selected] : routes
    const bounds = new LngLatBounds()
    for (const approach of fitting) {
      for (const point of approach.route.line) bounds.extend(point)
    }
    const { clientHeight: height } = map.getContainer()
    const panelHeight = map.getContainer().parentElement?.querySelector('.peak-routes-panel')?.clientHeight || 300
    map.fitBounds(bounds, {
      padding: {
        top: Math.min(100, height * 0.22),
        bottom: Math.min(panelHeight + 24, height * 0.72),
        left: 38, right: 38,
      },
      maxZoom: selected ? 15 : 13,
      duration: 650,
    })
  }, [map, routes, selected, minimized])

  useEffect(() => {
    if (!selected || !selectedProfilePoint || minimized) {
      elevationMarker.current?.remove()
      elevationMarker.current = null
      return
    }
    if (!elevationMarker.current) {
      const element = document.createElement('span')
      element.className = 'elevation-marker'
      element.setAttribute('aria-hidden', 'true')
      elevationMarker.current = new Marker({ element }).setLngLat(selectedProfilePoint.point).addTo(map)
      return
    }
    elevationMarker.current.setLngLat(selectedProfilePoint.point)
  }, [map, selected, selectedProfilePoint, minimized])

  useEffect(() => () => {
    elevationMarker.current?.remove()
    elevationMarker.current = null
    map.getSource<GeoJSONSource>('peak-routes')?.setData(emptyFeatures)
  }, [map])

  const panelContent = progress
    ? <div className="network-progress">
      <p>Loading the walking network…</p>
      <div className="network-progress-track" role="progressbar" aria-label="Downloading walking network"
        aria-valuemin={0} aria-valuemax={progress.total ?? progress.loaded} aria-valuenow={progress.loaded}>
        <span className={progress.total ? '' : 'indeterminate'}
          style={progress.total ? { width: `${Math.min(100, progress.loaded / progress.total * 100)}%` } : undefined} />
      </div>
      <small>{progress.total
        ? `${Math.round(progress.loaded / progress.total * 100)}% · ${(progress.loaded / 1_048_576).toFixed(2)} / ${(progress.total / 1_048_576).toFixed(2)} MB`
        : `${(progress.loaded / 1_048_576).toFixed(2)} MB downloaded`}</small>
    </div>
    : error
      ? <p role="alert">{error}</p>
      : routes === null
        ? <p role="status">Searching connected trailheads…</p>
        : routes.length === 0
          ? <p role="status">
            No connected one-way approaches up to 12 km ending on a mapped trail within 500 m of this summit, with at most 10% road distance at or below 2,050 m, were found within 15 km.
            Road segments above 2,050 m are exempt.
            {!includePermitWays && ' You can also try enabling permit-required ways if you have permission.'}
            {(!includeDemandingHiking || !includeAlpineHiking || !includePoorVisibility) &&
              ' Some technical or poor-visibility trails are currently excluded by the options below.'}
            The gap between the mapped trail and summit is not routed.
          </p>
          : <>
            <p className="peak-routes-intro">
              {routes.length} mapped one-way {routes.length === 1 ? 'approach' : 'approaches'}
              {' · '}routes up to 12 km · trailheads within 15 km · trail ends within 500 m of summit
              {' · '}road share ≤10% at/below 2,050 m; higher roads exempt
            </p>
            <div className="peak-routes-list" role="group" aria-label="Suggested trailheads">
              {routes.map(({ start, route }, index) => (
                <button className="peak-route-choice" key={`${start[0]}-${start[1]}`}
                  aria-pressed={selectedIndex === index} onClick={() => setSelectedIndex(index)}>
                  <span className="peak-route-number" style={{ backgroundColor: colors[index] }}>{index + 1}</span>
                  <span className="peak-route-place">
                    <strong>Trailhead {index + 1}</strong>
                    <small>{coordinates(start)}</small>
                  </span>
                  <span className="peak-route-stats">
                    <strong>{distanceLabel(route.distance)}</strong>
                    <small>{route.elevation ? `↑ ~${route.elevation.ascent.toLocaleString('en')} m` : 'Elevation n/a'}</small>
                    {route.usesPermitWays && <small className="permit-way-label">Permission may be required</small>}
                  </span>
                  {route.trailConditions.length > 0 &&
                    <small className="trail-condition-label">
                      {route.trailConditions.map(trailConditionLabel).join(' · ')}
                    </small>}
                </button>
              ))}
            </div>
            {selected && <div className="peak-route-detail">
              <div className="peak-route-detail-heading">
                <strong>Trailhead {selectedIndex! + 1} → near {peak.name ?? 'summit'}</strong>
                <button title="Download GPX" aria-label="Download GPX"
                  onClick={() => download(selected, selectedIndex!)}><Download size={16} /></button>
              </div>
              <div className="peak-route-summary">
                <strong>{distanceLabel(selected.route.distance)}</strong>
                {selected.route.elevation && <span>
                  ↑ ~{selected.route.elevation.ascent.toLocaleString('en')} m
                  {' · '}↓ ~{selected.route.elevation.descent.toLocaleString('en')} m
                </span>}
              </div>
              {selected.route.elevation && <>
                <ElevationProfile profile={selected.route.profile} stats={selected.route.elevation}
                  onSelect={setSelectedProfilePoint} />
                <p className="peak-route-elevation-note">
                  Approximate Copernicus DEM elevation · {Math.round(selected.route.elevation.coverage * 100)}% sample coverage
                </p>
              </>}
              <p className="peak-route-breakdown">
                Paths {Math.round(100 * selected.route.breakdown.paths / selected.route.distance)}%
                {' · '}Tracks {Math.round(100 * selected.route.breakdown.tracks / selected.route.distance)}%
                {' · '}Roads {Math.round(100 * selected.route.breakdown.roads / selected.route.distance)}%
              </p>
              {selected.route.highElevationRoadDistance > 0 &&
                <p className="peak-route-road-note">
                  {Math.round(100 * selected.route.highElevationRoadDistance / selected.route.distance)}% of the route uses roads above 2,050 m, exempt from the 10% road limit.
                </p>}
              {selected.route.usesPermitWays &&
                <p className="permit-way-warning" role="note">
                  This route uses permit-required mapped ways. Permission may be required; locked gates and explicit pedestrian restrictions remain excluded.
                </p>}
              {selected.route.trailConditions.length > 0 &&
                <div className="trail-condition-warning" role="note">
                  <strong>Mapped trail conditions — verify before attempting</strong>
                  <ul>
                    {selected.route.trailConditions.map(condition => (
                      <li key={`${condition.sacScale ?? ''}-${condition.trailVisibility ?? ''}`}>
                        {trailConditionLabel(condition)} · about {distanceLabel(condition.distance)} of this route
                      </li>
                    ))}
                  </ul>
                  <small>These OpenStreetMap ratings may be incomplete or out of date. T3/T4 terrain and poor visibility can require mountaineering skills and equipment.</small>
                </div>}
              {selected.route.offsets[1] > 0 &&
                <p>Mapped route ends about {Math.round(selected.route.offsets[1])} m from the summit; that gap is not included in the route or GPX.</p>}
              <p>Inferred trailhead and unverified route. Check trail access and conditions.</p>
            </div>}
          </>

  return <section className={`peak-routes-panel panel${minimized ? ' is-minimized' : ''}`}
    aria-label={`Hiking approaches to ${peak.name ?? 'peak'}`}>
    <div className="peak-routes-heading">
      <Footprints size={18} />
      <span>
        <strong>{minimized && selected
          ? `Trailhead ${selectedIndex! + 1} → near ${peak.name ?? 'summit'}`
          : 'Hiking approaches'}</strong>
        <small>{minimized && selected
          ? `${distanceLabel(selected.route.distance)} · route shown on map`
          : peak.name ?? 'Selected peak'}</small>
      </span>
      <button className="peak-routes-toggle" title={minimized ? 'Expand hiking approaches' : 'Minimize hiking approaches'}
        aria-label={minimized ? 'Expand hiking approaches' : 'Minimize hiking approaches'}
        aria-expanded={!minimized} onClick={() => {
          if (!minimized) setSelectedProfilePoint(null)
          setMinimized(!minimized)
        }}>
        {minimized ? <ChevronUp size={19} /> : <ChevronDown size={19} />}
      </button>
      <button className="peak-routes-close" title="Close hiking approaches" aria-label="Close hiking approaches"
        onClick={onClose}><X size={19} /></button>
    </div>
    {!minimized && <div className="peak-route-options" role="group" aria-label="Approach inclusion options">
      <label className="peak-route-option">
        <input type="checkbox" checked={includePermitWays}
          onChange={event => setIncludePermitWays(event.currentTarget.checked)} />
        <span>
          <strong>Permit-required ways</strong>
          <small>Permission may be needed.</small>
        </span>
      </label>
      <label className="peak-route-option">
        <input type="checkbox" checked={includeDemandingHiking}
          onChange={event => setIncludeDemandingHiking(event.currentTarget.checked)} />
        <span>
          <strong>Demanding hiking (T3)</strong>
          <small>Mountain-hiking terrain.</small>
        </span>
      </label>
      <label className="peak-route-option">
        <input type="checkbox" checked={includeAlpineHiking}
          onChange={event => setIncludeAlpineHiking(event.currentTarget.checked)} />
        <span>
          <strong>Alpine hiking (T4)</strong>
          <small>Alpine skills may be needed.</small>
        </span>
      </label>
      <label className="peak-route-option">
        <input type="checkbox" checked={includePoorVisibility}
          onChange={event => setIncludePoorVisibility(event.currentTarget.checked)} />
        <span>
          <strong>Poor-visibility trails</strong>
          <small>OSM tags “horrible” or “no”.</small>
        </span>
      </label>
    </div>}
    {!minimized && panelContent}
  </section>
}
