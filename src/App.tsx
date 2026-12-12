import { useEffect, useRef, useState } from 'react'
import { AttributionControl, Map, Marker, Popup, ScaleControl, type MapGeoJSONFeature } from 'maplibre-gl'
import { Crosshair, LocateFixed, Maximize, Minimize, Minus, Plus } from 'lucide-react'
import { home, limits, style } from './config/map'
import { addLandmarkIcons } from './config/hiking'
import { LocationPopup } from './LocationPopup'

function coordinates({ lat, lng }: { lat: number; lng: number }) {
  return `${Math.abs(lat).toFixed(4)}\u00b0 ${lat < 0 ? 'S' : 'N'}, ${Math.abs(lng).toFixed(4)}\u00b0 ${lng < 0 ? 'W' : 'E'}`
}

export default function App() {
  const container = useRef<HTMLDivElement>(null)
  const map = useRef<Map | null>(null)
  const [view, setView] = useState(home)
  const [fullscreen, setFullscreen] = useState(false)
  const [error, setError] = useState('')
  const [selection, setSelection] = useState<{ map: Map; feature: MapGeoJSONFeature } | null>(null)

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
    instance.on('style.load', () => addLandmarkIcons(instance))
    instance.addControl(new ScaleControl({ maxWidth: 110 }), 'bottom-left')
    instance.addControl(new AttributionControl({ compact: false }))

    const pin = document.createElement('button')
    pin.className = 'pin'
    pin.setAttribute('aria-label', 'Cangshan location')
    const marker = new Marker({ element: pin, anchor: 'bottom' })
      .setLngLat(home.center)
      .setPopup(new Popup({ offset: 50, focusAfterOpen: false })
        .setHTML(`<strong>Cangshan</strong><br>${coordinates(home.center)}`))
      .addTo(instance)

    const clickable = ['landmarks', 'pois']
    instance.on('mouseenter', clickable, () => { instance.getCanvas().style.cursor = 'pointer' })
    instance.on('mouseleave', clickable, () => { instance.getCanvas().style.cursor = '' })
    pin.addEventListener('click', () => setSelection(null))
    instance.on('click', event => {
      if (pin.contains(event.originalEvent.target as Node)) return
      const { x, y } = event.point
      const [feature] = instance.queryRenderedFeatures([[x - 5, y - 5], [x + 5, y + 5]], { layers: clickable })
      setSelection(feature?.geometry.type === 'Point' ? { map: instance, feature } : null)
    })

    const syncView = () => setView({
      center: instance.getCenter().wrap(), zoom: instance.getZoom(),
      bearing: instance.getBearing(), pitch: instance.getPitch(),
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
      marker.remove()
      instance.remove()
      map.current = null
    }
  }, [])

  const fullscreenLabel = fullscreen ? 'Exit fullscreen' : 'Enter fullscreen'

  return (
    <main>
      <div className="map" ref={container} />
      {selection && <LocationPopup {...selection} onClose={setSelection} />}
      <header className="panel">
        <img src={`${import.meta.env.BASE_URL}mountains.svg`} width="46" height="46" alt="" />
        <div>
          <h1>Cangshan</h1>
          <p>Dali, Yunnan, China</p>
        </div>
      </header>

      <div className="controls" role="group" aria-label="Map controls">
        <div className="panel zoom">
          <button aria-label="Zoom in" title="Zoom in" disabled={view.zoom >= limits.maxZoom}
            onClick={() => map.current?.zoomIn()}><Plus /></button>
          <button aria-label="Zoom out" title="Zoom out" disabled={view.zoom <= limits.minZoom}
            onClick={() => map.current?.zoomOut()}><Minus /></button>
        </div>
        <button className="panel compass" aria-label="Reset north" title="Reset north and tilt"
          onClick={() => map.current?.resetNorthPitch()}>
          <svg viewBox="0 0 32 32" style={{ transform: `rotate(${-view.bearing}deg)` }} aria-hidden="true">
            <path d="M16 1 22 16H10Z" fill="#e35542" />
            <path d="M16 31 22 16H10Z" fill="#3d514f" />
            <path d="M16 1 22 16 16 31Z" fill="#000" opacity=".17" />
          </svg>
        </button>
        <button className="panel" aria-label="Recenter on Cangshan" title="Recenter on Cangshan"
          onClick={() => map.current?.easeTo(home)}><LocateFixed /></button>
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
    </main>
  )
}
