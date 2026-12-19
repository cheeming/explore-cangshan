import { Fragment, useCallback, useEffect, useRef, useState, type PointerEvent } from 'react'
import { LngLatBounds, Marker, type GeoJSONSource, type Map } from 'maplibre-gl'
import {
  ArrowLeft, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Download, Footprints, X,
} from 'lucide-react'
import { ElevationProfile } from './ElevationProfile'
import { discoverTrailheadRoutes, type RoutingProgress } from './routingClient'
import {
  classifyApproaches, highElevationRoadThreshold, passingPeakRadius, toGpx, trailConditionLabel,
  type HikingApproach, type ProfilePoint, type Route, type TrailLandmark,
} from './routing'
import { steepnessSegments } from './steepness'
import { category, type Place } from './places'

const colors = ['#bd4b31', '#2867a2', '#27815c', '#8654a4', '#b77a20',
  '#267d83', '#bb4779', '#65752f', '#5a5caa', '#a35628']
const emptyFeatures = { type: 'FeatureCollection' as const, features: [] }
const roadThresholdLabel = `${highElevationRoadThreshold.toLocaleString('en')} m`
const landmarkKinds = new Set(['place_of_worship', 'attraction', 'saddle', 'picnic_site'])
const naturalKinds = new Set(['spring', 'viewpoint', 'cave_entrance'])

type Props = {
  map: Map
  peak: Place
  places?: Place[]
  onClose: () => void
}

function distanceLabel(distance: number) {
  return distance < 1000 ? `${Math.round(distance)} m` : `${(distance / 1000).toFixed(1)} km`
}

function coordinates([lng, lat]: [number, number]) {
  return `${Math.abs(lat).toFixed(4)}° ${lat < 0 ? 'S' : 'N'}, ${Math.abs(lng).toFixed(4)}° ${lng < 0 ? 'W' : 'E'}`
}

function download(route: Route, index: number, alternative?: number) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([toGpx(route)], { type: 'application/gpx+xml' }))
  const suffix = alternative == null ? '' : `-alt-${alternative + 1}`
  link.download = `cangshan-peak-approach-${index + 1}${suffix}.gpx`
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}

export function PeakRoutesPanel({ map, peak, places, onClose }: Props) {
  const [routes, setRoutes] = useState<HikingApproach[] | null>(null)
  const [selection, setSelection] = useState<{ index: number; alternative?: number } | null>(null)
  const [mobile, setMobile] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(max-width: 850px)').matches,
  )
  const [selectorMinimized, setSelectorMinimized] = useState(false)
  const [detailsMinimized, setDetailsMinimized] = useState(false)
  const [showOptions, setShowOptions] = useState(false)
  const [mobilePane, setMobilePane] = useState<'routes' | 'details'>('routes')
  const [mobileSnap, setMobileSnap] = useState<'peek' | 'half' | 'full'>('half')
  const [includePermitWays, setIncludePermitWays] = useState(true)
  const [includeDemandingHiking, setIncludeDemandingHiking] = useState(true)
  const [includeAlpineHiking, setIncludeAlpineHiking] = useState(true)
  const [includePoorVisibility, setIncludePoorVisibility] = useState(true)
  const [progress, setProgress] = useState<RoutingProgress | null>(null)
  const [error, setError] = useState('')
  const [selectedProfilePoint, setSelectedProfilePoint] = useState<ProfilePoint | null>(null)
  const trailheadMarkers = useRef<{ marker: Marker; element: HTMLButtonElement }[]>([])
  const dragStart = useRef<{ y: number; snap: 'peek' | 'half' | 'full' } | null>(null)
  const elevationMarker = useRef<Marker | null>(null)
  const selectedIndex = selection?.index
  const primary = selectedIndex == null ? null : routes?.[selectedIndex]
  const selected = selection?.alternative == null ? primary : primary?.alternatives[selection.alternative]
  const choices: { index: number; alternative?: number; route: HikingApproach | HikingApproach['alternatives'][number] }[] =
    routes?.flatMap((approach, index) => [
    { index, route: approach },
    ...approach.alternatives.map((alternative, alternativeIndex) => ({
      index, alternative: alternativeIndex, route: alternative,
    })),
  ]) ?? []
  const selectedChoice = choices.findIndex(choice => choice.index === selectedIndex &&
    choice.alternative === selection?.alternative)

  const selectRoute = useCallback((next: { index: number; alternative?: number }) => {
    setSelection(next)
    setDetailsMinimized(false)
    if (mobile) {
      setMobilePane('details')
      setMobileSnap('half')
    }
  }, [mobile])

  function selectRelativeRoute(offset: number) {
    const next = choices[selectedChoice + offset]
    if (!next) return
    setSelection({ index: next.index, alternative: next.alternative })
    setDetailsMinimized(false)
    if (mobile) setMobilePane('details')
  }

  useEffect(() => {
    const media = window.matchMedia('(max-width: 850px)')
    const update = () => setMobile(media.matches)
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])

  function handleSheetPointerDown(event: PointerEvent<HTMLDivElement>) {
    if (!mobile) return
    dragStart.current = { y: event.clientY, snap: mobileSnap }
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  function handleSheetPointerUp(event: PointerEvent<HTMLDivElement>) {
    const start = dragStart.current
    dragStart.current = null
    if (!start || Math.abs(event.clientY - start.y) < 36) return
    const order = ['peek', 'half', 'full'] as const
    const index = order.indexOf(start.snap)
    setMobileSnap(order[Math.max(0, Math.min(order.length - 1,
      index + (event.clientY < start.y ? 1 : -1)))])
  }

  useEffect(() => {
    let current = true
    setRoutes(null)
    setSelection(null)
    setError('')
    setProgress(null)
    const landmarks: TrailLandmark[] = []
    for (const { name, kind, lng, lat } of places ?? []) {
      if (naturalKinds.has(kind) || (name && landmarkKinds.has(kind))) {
        landmarks.push({ name: name || category(kind), kind, point: [lng, lat] })
      }
    }
    discoverTrailheadRoutes([peak.lng, peak.lat], {
      landmarks,
      includePermitWays,
      includeDemandingHiking,
      includeAlpineHiking,
      includePoorVisibility,
    }, value => {
      if (current) setProgress(value)
    }).then(result => {
      if (!current) return
      setProgress(null)
      const peaks = places?.filter(place => place.kind === 'peak') ?? []
      setRoutes(classifyApproaches(result.routes, [peak.lng, peak.lat], peaks))
    }).catch(() => {
      if (!current) return
      setProgress(null)
      setError('Could not load the walking network. Check your connection and try again.')
    })
    return () => { current = false }
  }, [
    peak.lat, peak.lng, places, includePermitWays, includeDemandingHiking,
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
      features: routes.flatMap((approach, index) => {
        const active = selectedIndex === index && selected
        const base = { color: colors[index], selected: Boolean(active) }
        if (!active) return (selected ? [approach] : [approach, ...approach.alternatives]).map(({ route }) => ({
          type: 'Feature' as const,
          properties: base,
          geometry: { type: 'LineString' as const, coordinates: route.line },
        }))
        const { route } = active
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
  }, [map, routes, selectedIndex, selected])

  useEffect(() => {
    if (!routes) return
    const markers = routes.map((route, index) => {
      const element = document.createElement('button')
      element.type = 'button'
      element.className = 'peak-trailhead-marker'
      element.textContent = String(index + 1)
      element.title = `Trailhead ${index + 1}` + (route.viaPeaks.length
        ? ` · Ridge traverse near ${route.viaPeaks.join(' → ')}` : ' · Direct approach')
      element.setAttribute('aria-label', `Select ${element.title}`)
      element.style.backgroundColor = colors[index]
      element.addEventListener('click', event => {
        event.stopPropagation()
        selectRoute({ index })
      })
      const marker = new Marker({ element }).setLngLat(route.start).addTo(map)
      return { marker, element }
    })
    trailheadMarkers.current = markers
    return () => {
      markers.forEach(({ marker }) => marker.remove())
      trailheadMarkers.current = []
    }
  }, [map, routes, selectRoute])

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
    const container = map.getContainer()
    const { clientHeight: height } = container
    const workspace = container.parentElement?.querySelector('.peak-routes-workspace')
    const selector = workspace?.querySelector<HTMLElement>('.peak-routes-panel')
    const detailPanel = workspace?.querySelector<HTMLElement>('.peak-route-details-panel')
    const selectorRect = selector?.getBoundingClientRect()
    const detailRect = detailPanel?.getBoundingClientRect()
    const selectorVisible = selector && getComputedStyle(selector).display !== 'none'
    const detailsVisible = detailPanel && getComputedStyle(detailPanel).display !== 'none'
    const leftInset = mobile || !selectorVisible ? 38
      : Math.max(38, (selectorRect?.right ?? 0) - container.getBoundingClientRect().left + 24)
    const panelHeight = detailsVisible && detailRect
      ? container.getBoundingClientRect().bottom - detailRect.top
      : mobile && selectorVisible && selectorRect
        ? container.getBoundingClientRect().bottom - selectorRect.top : 80
    map.fitBounds(bounds, {
      padding: {
        top: Math.min(100, height * 0.22),
        bottom: Math.min(panelHeight + 24, height * 0.72),
        left: Math.min(leftInset, container.clientWidth * 0.45), right: 38,
      },
      maxZoom: selected ? 15 : 13,
      duration: 650,
    })
  }, [map, routes, selected, mobile])

  useEffect(() => {
    if (!selected || !selectedProfilePoint || detailsMinimized || (mobile && mobilePane !== 'details')) {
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
  }, [map, selected, selectedProfilePoint, detailsMinimized, mobile, mobilePane])

  useEffect(() => () => {
    elevationMarker.current?.remove()
    elevationMarker.current = null
    map.getSource<GeoJSONSource>('peak-routes')?.setData(emptyFeatures)
  }, [map])

  const selectorContent = progress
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
            No connected approaches up to 12 km from trailheads within 15 km end within 500 m of this summit
            and meet the 10% road limit. Roads above {roadThresholdLabel} are exempt.
            {!includePermitWays && ' You can also try enabling permit-required ways if you have permission.'}
            {(!includeDemandingHiking || !includeAlpineHiking || !includePoorVisibility) &&
              ' Some technical or poor-visibility trails are currently excluded by the options below.'}
            The gap between the mapped trail and summit is not routed.
          </p>
          : <>
            <p className="peak-routes-intro">
              {routes.length} mapped {routes.length === 1 ? 'trailhead' : 'trailheads'}
              {' · '}routes up to 12 km · trailheads within 15 km · trail ends within 500 m of summit
              {' · '}roads at or below {roadThresholdLabel} ≤10%
            </p>
            <div className="peak-routes-list" role="group" aria-label="Suggested trailheads">
              {routes.map(({ start, route, viaPeaks, landmarks, alternatives }, index) => <Fragment key={`${start[0]}-${start[1]}`}>
                {(index === 0 || (viaPeaks.length > 0 && !routes[index - 1].viaPeaks.length)) &&
                  <h3>{viaPeaks.length ? 'Ridge traverses' : 'Direct approaches'}</h3>}
                <button className="peak-route-choice"
                  aria-pressed={selectedIndex === index && selection?.alternative == null}
                  onClick={() => selectRoute({ index })}>
                  <span className="peak-route-number" style={{ backgroundColor: colors[index] }}>{index + 1}</span>
                  <span className="peak-route-place">
                    <strong>Trailhead {index + 1}</strong>
                    {route.elevation?.start != null &&
                      <small>Start ~{route.elevation.start.toLocaleString('en')} m</small>}
                    <small>{coordinates(start)}</small>
                  </span>
                  <span className="peak-route-stats">
                    <strong>{distanceLabel(route.distance)}</strong>
                    <small>{route.elevation ? `↑ ~${route.elevation.ascent.toLocaleString('en')} m` : 'Elevation n/a'}</small>
                    {route.usesPermitWays && <small className="permit-way-label">Permission may be required</small>}
                  </span>
                  {viaPeaks.length > 0 &&
                    <small className="ridge-route-label">
                      Near {viaPeaks.join(' → ')}
                      {route.elevation && ` · ↓ ~${route.elevation.descent.toLocaleString('en')} m`}
                    </small>}
                  {landmarks.length > 0 &&
                    <small className="ridge-route-label">Near {landmarks.join(' → ')}</small>}
                  {route.trailConditions.length > 0 &&
                    <small className="trail-condition-label">
                      {route.trailConditions.map(trailConditionLabel).join(' · ')}
                    </small>}
                </button>
                {alternatives.map((choice, alternative) =>
                  <button key={alternative} className="peak-route-choice peak-route-alternative"
                    aria-pressed={selectedIndex === index && selection?.alternative === alternative}
                    onClick={() => selectRoute({ index, alternative })}>
                    <span>{choice.spur ? `Cave out-and-back (+${distanceLabel(choice.spur)})` :
                      `Alternative near ${choice.landmarks.join(' → ')}`}</span>
                    <strong>{distanceLabel(choice.route.distance)}</strong>
                    {choice.route.usesPermitWays && <small className="permit-way-label">Permission may be required</small>}
                    {choice.route.trailConditions.length > 0 &&
                      <small className="trail-condition-label">{choice.route.trailConditions.map(trailConditionLabel).join(' · ')}</small>}
                  </button>)}
              </Fragment>)}
            </div>
          </>

  const selectedTitle = selected?.spur ? 'Cave out-and-back'
    : selection?.alternative != null ? `Alternative near ${selected?.landmarks.join(' → ')}`
      : selected?.viaPeaks.length ? `Via ${selected.viaPeaks.join(' → ')}` : `Trailhead ${selectedIndex! + 1}`

  return <div className={`peak-routes-workspace mobile-pane-${mobilePane} mobile-snap-${mobileSnap}`}>
    <section className={`peak-routes-panel panel${selectorMinimized ? ' is-minimized' : ''}`}
      aria-label={`Hiking routes to ${peak.name ?? 'peak'}`}>
      <div className="peak-sheet-grabber" aria-hidden="true"
        onPointerDown={handleSheetPointerDown} onPointerUp={handleSheetPointerUp} />
      <div className="peak-routes-heading">
        <Footprints size={18} />
        <span>
          <strong>Hiking routes</strong>
          <small>{peak.name ?? 'Selected peak'}{routes
            ? ` · ${routes.length} trailheads · ${routes.reduce((count, route) => count + 1 + route.alternatives.length, 0)} routes`
            : ''}</small>
        </span>
        <button className="peak-routes-toggle" title={selectorMinimized ? 'Expand route selector' : 'Minimize route selector'}
          aria-label={selectorMinimized ? 'Expand route selector' : 'Minimize route selector'}
          aria-expanded={!selectorMinimized} onClick={() => {
            if (mobile) {
              setSelectorMinimized(false)
              setMobileSnap(mobileSnap === 'peek' ? 'half' : 'peek')
            }
            else setSelectorMinimized(!selectorMinimized)
          }}>
          {mobile ? mobileSnap === 'peek' ? <ChevronUp size={19} /> : <ChevronDown size={19} />
            : selectorMinimized ? <ChevronUp size={19} /> : <ChevronDown size={19} />}
        </button>
        <button className="peak-routes-close" title="Close hiking routes" aria-label="Close hiking routes"
          onClick={onClose}><X size={19} /></button>
      </div>
      {!selectorMinimized && <div className="peak-routes-content">
        <button className="peak-route-options-toggle" aria-expanded={showOptions}
          onClick={() => setShowOptions(!showOptions)}>
          <span>Hiking options</span>{showOptions ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
        </button>
        {showOptions && <div className="peak-route-options" role="group" aria-label="Approach inclusion options">
          <label className="peak-route-option">
            <input type="checkbox" checked={includePermitWays}
              onChange={event => setIncludePermitWays(event.currentTarget.checked)} />
            <span><strong>Permit-required ways</strong><small>Permission may be needed.</small></span>
          </label>
          <label className="peak-route-option">
            <input type="checkbox" checked={includeDemandingHiking}
              onChange={event => setIncludeDemandingHiking(event.currentTarget.checked)} />
            <span><strong>Demanding hiking (T3)</strong><small>Mountain-hiking terrain.</small></span>
          </label>
          <label className="peak-route-option">
            <input type="checkbox" checked={includeAlpineHiking}
              onChange={event => setIncludeAlpineHiking(event.currentTarget.checked)} />
            <span><strong>Alpine hiking (T4)</strong><small>Alpine skills may be needed.</small></span>
          </label>
          <label className="peak-route-option">
            <input type="checkbox" checked={includePoorVisibility}
              onChange={event => setIncludePoorVisibility(event.currentTarget.checked)} />
            <span><strong>Poor-visibility trails</strong><small>OSM tags “horrible” or “no”.</small></span>
          </label>
        </div>}
        <div className="peak-routes-scroll">{selectorContent}</div>
      </div>}
    </section>
    {selected && <section className={`peak-route-details-panel panel${detailsMinimized ? ' is-minimized' : ''}`}
      aria-label={`Details for ${selectedTitle}`}>
      <div className="peak-sheet-grabber" aria-hidden="true"
        onPointerDown={handleSheetPointerDown} onPointerUp={handleSheetPointerUp} />
      <div className="peak-route-details-heading">
        <button className="peak-route-back" aria-label="Back to route list" onClick={() => setMobilePane('routes')}>
          <ArrowLeft size={18} /><span>Routes</span>
        </button>
        <span className="peak-route-details-title">
          <strong>{selectedTitle}</strong>
          <small>Trailhead {selectedIndex! + 1} → {peak.name ?? 'summit'}</small>
        </span>
        <button title="Download GPX" aria-label="Download GPX"
          onClick={() => download(selected.route, selectedIndex!, selection?.alternative)}><Download size={17} /></button>
        <button className="peak-details-toggle" title={detailsMinimized ? 'Expand route details' : 'Minimize route details'}
          aria-label={detailsMinimized ? 'Expand route details' : 'Minimize route details'}
          aria-expanded={!detailsMinimized} onClick={() => {
            if (mobile) {
              setDetailsMinimized(false)
              setMobileSnap(mobileSnap === 'peek' ? 'half' : 'peek')
            }
            else setDetailsMinimized(!detailsMinimized)
          }}>
          {mobile ? mobileSnap === 'peek' ? <ChevronUp size={19} /> : <ChevronDown size={19} />
            : detailsMinimized ? <ChevronUp size={19} /> : <ChevronDown size={19} />}
        </button>
        <button title="Close route details" aria-label="Close route details"
          onClick={() => {
            if (mobile) setMobilePane('routes')
            else { setSelection(null); setSelectedProfilePoint(null) }
          }}><X size={19} /></button>
      </div>
      {!detailsMinimized && <div className="peak-route-details-content">
        <div className="peak-route-summary">
          <strong>{distanceLabel(selected.route.distance)}</strong>
          {selected.route.elevation && <span>
            ↑ ~{selected.route.elevation.ascent.toLocaleString('en')} m
            {' · '}↓ ~{selected.route.elevation.descent.toLocaleString('en')} m
          </span>}
        </div>
        {selected.spur && <p>Cave out-and-back · {distanceLabel(selected.spur)} round trip included</p>}
        {selected.landmarks.length > 0 && <p>Near {selected.landmarks.join(' → ')}</p>}
        {selected.viaPeaks.length > 0 &&
          <p>Ridge traverse · passes within {passingPeakRadius} m of {selected.viaPeaks.join(' → ')} on the map.</p>}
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
            {distanceLabel(selected.route.highElevationRoadDistance)} of road walking above {roadThresholdLabel} is exempt from the 10% limit.
          </p>}
        {selected.route.usesPermitWays &&
          <p className="permit-way-warning" role="note">
            This route uses permit-required mapped ways. Permission may be required; locked gates and explicit pedestrian restrictions remain excluded.
          </p>}
        {selected.route.trailConditions.length > 0 &&
          <div className="trail-condition-warning" role="note">
            <strong>Mapped trail conditions — verify before attempting</strong>
            <ul>{selected.route.trailConditions.map(condition => (
              <li key={`${condition.sacScale ?? ''}-${condition.trailVisibility ?? ''}`}>
                {trailConditionLabel(condition)} · about {distanceLabel(condition.distance)} of this route
              </li>
            ))}</ul>
            <small>These OpenStreetMap ratings may be incomplete or out of date. T3/T4 terrain and poor visibility can require mountaineering skills and equipment.</small>
          </div>}
        {selected.route.offsets[1] > 0 &&
          <p>Mapped route ends about {Math.round(selected.route.offsets[1])} m from the summit; that gap is not included in the route or GPX.</p>}
        <p>Inferred trailhead and unverified route. Check trail access and conditions.</p>
        <div className="peak-route-stepper" aria-label="Compare routes">
          <button disabled={selectedChoice <= 0} onClick={() => selectRelativeRoute(-1)}>
            <ChevronLeft size={17} /> Previous
          </button>
          <span>{selectedChoice + 1} / {choices.length}</span>
          <button disabled={selectedChoice < 0 || selectedChoice >= choices.length - 1}
            onClick={() => selectRelativeRoute(1)}>
            Next <ChevronRight size={17} />
          </button>
        </div>
      </div>}
    </section>}
  </div>
}
