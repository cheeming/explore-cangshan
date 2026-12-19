import { useCallback, useEffect, useRef, useState } from 'react'
import { AttributionControl, Map, Marker, ScaleControl, type GeoJSONSource } from 'maplibre-gl'
import { Crosshair, LoaderCircle, LocateFixed, Maximize, Minimize, Minus, Mountain, Plus } from 'lucide-react'
import { home, limits, style } from './config/map'
import { addLandmarkIcons } from './config/hiking'
import { DroppedPin } from './DroppedPin'
import { LocationPopup } from './LocationPopup'
import { PeakRoutesPanel } from './PeakRoutesPanel'
import { PlaceSearch } from './PlaceSearch'
import { RoutePanel, type Endpoints } from './RoutePanel'
import { indexPlaces, type Place, type PlaceIndex } from './places'

function coordinates({ lat, lng }: { lat: number; lng: number }) {
  return `${Math.abs(lat).toFixed(4)}\u00b0 ${lat < 0 ? 'S' : 'N'}, ${Math.abs(lng).toFixed(4)}\u00b0 ${lng < 0 ? 'W' : 'E'}`
}

const contourLayers = ['contours-minor', 'contours-index', 'contours-labels']

function setContourVisibility(map: Map, visible: boolean) {
  for (const layer of contourLayers) {
    if (map.getLayer(layer)) map.setLayoutProperty(layer, 'visibility', visible ? 'visible' : 'none')
  }
}

function saveContourPreference(visible: boolean) {
  try {
    localStorage.setItem('cangshan-contours', String(visible))
  } catch {
    return
  }
}

export default function App() {
  const container = useRef<HTMLDivElement>(null)
  const map = useRef<Map | null>(null)
  const userMarker = useRef<Marker | null>(null)
  const [locating, setLocating] = useState(false)
  const [locationError, setLocationError] = useState('')
  const [view, setView] = useState(home)
  const [fullscreen, setFullscreen] = useState(false)
  const [error, setError] = useState('')
  const [contoursVisible, setContoursVisible] = useState(() => {
    try {
      return localStorage.getItem('cangshan-contours') !== 'false'
    } catch {
      return true
    }
  })
  const contoursVisibleRef = useRef(contoursVisible)
  const [selection, setSelection] = useState<{ map: Map; place: Place } | null>(null)
  const [endpoints, setEndpoints] = useState<Endpoints | null>(null)
  const [peakExploration, setPeakExploration] = useState<{ map: Map; peak: Place } | null>(null)
  const peakExplorationActive = useRef(false)
  const [places, setPlaces] = useState<{ all: Place[]; index: PlaceIndex } | null>(null)

  useEffect(() => {
    peakExplorationActive.current = peakExploration !== null
    if (peakExploration && map.current) map.current.getCanvas().style.cursor = ''
  }, [peakExploration])

  useEffect(() => {
    let instance: Map
    try {
      instance = new Map({
        container: container.current!, style, ...home, ...limits,
        attributionControl: false,
      })
    } catch (cause) {
      console.error(cause)
      setError('Unable to start the map. Check that WebGL 2 is enabled.')
      return
    }
    map.current = instance
    instance.on('style.load', () => {
      addLandmarkIcons(instance)
      setContourVisibility(instance, contoursVisibleRef.current)
    })
    instance.once('load', async () => {
      const data = await instance.getSource<GeoJSONSource>('landmarks')?.getData()
      if (map.current === instance && data?.type === 'FeatureCollection') {
        const all = data.features.map((feature: { properties: Place }) => feature.properties)
        setPlaces({ all, index: indexPlaces(all) })
      }
    })
    instance.addControl(new ScaleControl({ maxWidth: 110 }), 'bottom-left')
    instance.addControl(new AttributionControl({
      compact: false,
      customAttribution: '<a href="https://registry.opendata.aws/copernicus-dem/" title="Produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved.">Elevation data: Copernicus DEM</a>',
    }))

    const clickable = ['landmarks', 'settlements', 'pois']
    instance.on('mouseenter', clickable, () => {
      if (!peakExplorationActive.current) instance.getCanvas().style.cursor = 'pointer'
    })
    instance.on('mouseleave', clickable, () => { instance.getCanvas().style.cursor = '' })
    let suppressNextClick = false
    let suppressClickTimer: number | undefined
    let longPressTimer: number | undefined
    let lastTouch = 0
    const activeTouchPointers = new Set<number>()
    let longPressPointer: number | undefined
    let touchOrigin: { x: number; y: number } | undefined
    let multiTouchGesture = false
    const canvas = instance.getCanvas()
    const dropPin = (point: { x: number; y: number }) => {
      if (peakExplorationActive.current) return
      const { lng, lat } = instance.unproject([point.x, point.y])
      setLocationError('')
      setSelection({ map: instance, place: { kind: 'pin', name: 'Dropped pin', lng, lat } })
    }
    const clearLongPressTimer = () => {
      if (longPressTimer !== undefined) window.clearTimeout(longPressTimer)
      longPressTimer = undefined
    }
    const onPointerDown = (event: PointerEvent) => {
      if (event.pointerType !== 'touch') return
      lastTouch = Date.now()
      activeTouchPointers.add(event.pointerId)
      if (activeTouchPointers.size > 1) {
        // Once a pinch or other multi-touch gesture begins, never turn the
        // remaining finger into a long press after the second finger lifts.
        multiTouchGesture = true
        clearLongPressTimer()
        longPressPointer = undefined
        touchOrigin = undefined
        return
      }
      if (peakExplorationActive.current || event.button !== 0 || event.target !== canvas) return
      longPressPointer = event.pointerId
      touchOrigin = { x: event.clientX, y: event.clientY }
      longPressTimer = window.setTimeout(() => {
        longPressTimer = undefined
        if (peakExplorationActive.current || multiTouchGesture ||
          activeTouchPointers.size !== 1 || !activeTouchPointers.has(event.pointerId)) return
        suppressNextClick = true
        if (suppressClickTimer !== undefined) window.clearTimeout(suppressClickTimer)
        suppressClickTimer = window.setTimeout(() => { suppressNextClick = false }, 1500)
        const bounds = canvas.getBoundingClientRect()
        dropPin({ x: event.clientX - bounds.left, y: event.clientY - bounds.top })
      }, 500)
    }
    const onPointerMove = (event: PointerEvent) => {
      if (event.pointerId !== longPressPointer || !touchOrigin) return
      if (Math.hypot(event.clientX - touchOrigin.x, event.clientY - touchOrigin.y) > 10) {
        clearLongPressTimer()
        longPressPointer = undefined
        touchOrigin = undefined
      }
    }
    const onPointerEnd = (event: PointerEvent) => {
      activeTouchPointers.delete(event.pointerId)
      if (event.pointerId === longPressPointer) {
        clearLongPressTimer()
        longPressPointer = undefined
        touchOrigin = undefined
      }
      if (activeTouchPointers.size === 0) {
        // Only a completely new touch sequence may start another pin hold.
        multiTouchGesture = false
        clearLongPressTimer()
        longPressPointer = undefined
        touchOrigin = undefined
      }
    }
    const preventContextMenu = (event: MouseEvent) => event.preventDefault()
    // Track touch pointers at the window so a second finger that starts just
    // outside the map canvas still cancels this map long-press gesture.
    window.addEventListener('pointerdown', onPointerDown, true)
    canvas.addEventListener('contextmenu', preventContextMenu)
    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('pointerup', onPointerEnd)
    window.addEventListener('pointercancel', onPointerEnd)
    instance.on('contextmenu', event => {
      event.preventDefault()
      if (peakExplorationActive.current || Date.now() - lastTouch < 1500) return
      dropPin(event.point)
    })
    instance.on('click', event => {
      if (suppressNextClick) {
        suppressNextClick = false
        if (suppressClickTimer !== undefined) window.clearTimeout(suppressClickTimer)
        suppressClickTimer = undefined
        return
      }
      const { x, y } = event.point
      const [feature] = instance.queryRenderedFeatures([[x - 5, y - 5], [x + 5, y + 5]], { layers: clickable })
      if (feature?.geometry.type !== 'Point') return setSelection(null)
      if (peakExplorationActive.current) return
      const [lng, lat] = feature.geometry.coordinates
      setPeakExploration(null)
      setSelection({ map: instance, place: { lng, lat, kind: 'place', ...feature.properties } })
    })

    const syncView = () => setView({
      center: instance.getCenter().wrap(), zoom: instance.getZoom(),
      bearing: instance.getBearing(),
    })
    syncView()
    instance.on('move', syncView)
    instance.on('error', event => {
      console.error(event.error)
      if ('sourceId' in event && event.sourceId === 'osm') {
        setError('The regional map could not load. Check the map archive and connection.')
      } else if ('sourceId' in event && event.sourceId === 'landmarks') {
        setError('The landmark overlay could not load.')
      }
    })
    instance.on('movestart', () => setError(''))
    const syncFullscreen = () => setFullscreen(!!document.fullscreenElement)
    document.addEventListener('fullscreenchange', syncFullscreen)
    return () => {
      document.removeEventListener('fullscreenchange', syncFullscreen)
      clearLongPressTimer()
      activeTouchPointers.clear()
      if (suppressClickTimer !== undefined) window.clearTimeout(suppressClickTimer)
      window.removeEventListener('pointerdown', onPointerDown, true)
      canvas.removeEventListener('contextmenu', preventContextMenu)
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', onPointerEnd)
      window.removeEventListener('pointercancel', onPointerEnd)
      userMarker.current?.remove()
      userMarker.current = null
      instance.remove()
      map.current = null
    }
  }, [])

  function showPlace(place: Place) {
    const instance = map.current
    if (!instance) return
    setLocationError('')
    setPeakExploration(null)
    instance.easeTo({ center: [place.lng, place.lat], zoom: place.kind === 'city' ? 12 : 15, duration: 650 })
    setSelection({ map: instance, place })
  }

  function setEndpoint(side: 'start' | 'end') {
    if (!selection) return
    setPeakExploration(null)
    setEndpoints({ ...endpoints, map: selection.map, [side]: selection.place })
    setSelection(null)
  }

  function explorePeak() {
    if (!selection || selection.place.kind !== 'peak') return
    setEndpoints(null)
    setPeakExploration({ map: selection.map, peak: selection.place })
    setSelection(null)
  }

  const movePin = useCallback((position: { lng: number; lat: number }) => {
    setSelection(current => current?.place.kind === 'pin'
      ? { ...current, place: { ...current.place, ...position } }
      : current)
  }, [])

  function locate() {
    const instance = map.current
    if (!instance || locating) return
    if (!navigator.geolocation) {
      setLocationError(window.isSecureContext ? 'Location is unavailable in this browser.' : 'Open this map over HTTPS to use your location.')
      return
    }

    setLocationError('')
    setLocating(true)
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      if (map.current !== instance) return
      setLocating(false)
      const center = { lng: coords.longitude, lat: coords.latitude }
      const bounds = instance.getMaxBounds()
      if (bounds && !bounds.contains(center)) {
        userMarker.current?.remove()
        userMarker.current = null
        setLocationError('Your location is outside the Cangshan and Dali map area.')
        return
      }

      setSelection(null)
      if (!userMarker.current) {
        const dot = document.createElement('div')
        dot.className = 'user-location'
        dot.setAttribute('role', 'img')
        dot.setAttribute('aria-label', 'Your location')
        userMarker.current = new Marker({ element: dot }).setLngLat(center).addTo(instance)
      } else {
        userMarker.current.setLngLat(center)
      }
      instance.easeTo({ center, zoom: Math.max(instance.getZoom(), 15) })
    }, err => {
      if (map.current !== instance) return
      setLocating(false)
      setLocationError(err.code === 1 ? 'Allow location access in your browser settings and try again.'
        : err.code === 3 ? 'Location request timed out. Try again.'
        : 'Location unavailable. Check your device location settings and try again.')
    }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 })
  }

  const fullscreenLabel = fullscreen ? 'Exit fullscreen' : 'Enter fullscreen'
  const locationLabel = locating ? 'Finding your location' : 'Recenter on my location'
  const contourLabel = contoursVisible ? 'Hide contour lines' : 'Show contour lines'

  return (
    <main>
      <div className="map" ref={container} />
      {selection?.place.kind === 'pin' && <DroppedPin map={selection.map} place={selection.place} onMove={movePin} />}
      {selection && <LocationPopup {...selection} onClose={setSelection}
        onRoute={setEndpoint} onExplore={explorePeak} />}
      <header className="panel">
        <img src={`${import.meta.env.BASE_URL}mountains.svg`} width="46" height="46" alt="" />
        <div>
          <h1>Cangshan</h1>
          <p>Dali, Yunnan, China</p>
        </div>
      </header>
      {endpoints && <RoutePanel endpoints={endpoints} onChange={setEndpoints} hidden={!!selection} />}
      {peakExploration && <PeakRoutesPanel map={peakExploration.map} peak={peakExploration.peak} places={places?.all}
        onClose={() => setPeakExploration(null)} />}
      <PlaceSearch index={places?.index ?? null} onSelect={showPlace} />

      <div className="controls" role="group" aria-label="Map controls">
        <div className="panel zoom">
          <button aria-label="Zoom in" title="Zoom in" disabled={view.zoom >= limits.maxZoom}
            onClick={() => map.current?.zoomIn()}><Plus /></button>
          <button aria-label="Zoom out" title="Zoom out" disabled={view.zoom <= limits.minZoom}
            onClick={() => map.current?.zoomOut()}><Minus /></button>
        </div>
        <button className="panel compass" aria-label="Reset north" title="Reset north"
          onClick={() => map.current?.resetNorth()}>
          <svg viewBox="0 0 32 32" style={{ transform: `rotate(${-view.bearing}deg)` }} aria-hidden="true">
            <path d="M16 1 22 16H10Z" fill="#e35542" />
            <path d="M16 31 22 16H10Z" fill="#3d514f" />
            <path d="M16 1 22 16 16 31Z" fill="#000" opacity=".17" />
          </svg>
        </button>
        <button className="panel" aria-label={locationLabel} title={locationLabel}
          disabled={locating} aria-busy={locating} onClick={locate}>
          {locating ? <LoaderCircle className="locating" /> : <LocateFixed />}
        </button>
        <button className="panel" aria-label={contourLabel} title={contourLabel} aria-pressed={contoursVisible}
          onClick={() => {
            const visible = !contoursVisible
            contoursVisibleRef.current = visible
            setContoursVisible(visible)
            saveContourPreference(visible)
            if (map.current) setContourVisibility(map.current, visible)
          }}>
          <Mountain />
        </button>
        {document.fullscreenEnabled && (
          <button className="panel" aria-label={fullscreenLabel} title={fullscreenLabel}
            onClick={() => fullscreen ? document.exitFullscreen() : document.documentElement.requestFullscreen()}>
            {fullscreen ? <Minimize /> : <Maximize />}
          </button>
        )}
      </div>

      <div className="panel readout" title="Map center and zoom level">
        <Crosshair size={16} /> {coordinates(view.center)}
        <span>Zoom {Number(view.zoom.toFixed(1))}</span>
      </div>
      {error && <div className="panel error" role="alert">{error} <button onClick={() => location.reload()}>Reload</button></div>}
      {!error && locationError && <div className="panel error" role="alert">{locationError} <button onClick={() => setLocationError('')}>Dismiss</button></div>}
    </main>
  )
}
