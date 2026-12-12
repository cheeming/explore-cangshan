import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Popup, type Map, type MapGeoJSONFeature } from 'maplibre-gl'
import { Check, Copy, ExternalLink } from 'lucide-react'
import landmarks from './config/landmarks.json'

type Props = {
  map: Map
  feature: MapGeoJSONFeature
  onClose: (value: null) => void
}

export function LocationPopup({ map, feature, onClose }: Props) {
  const [body] = useState(() => document.createElement('div'))
  const [copyLabel, setCopyLabel] = useState('Copy coordinates')
  const [x, y] = feature.geometry.type === 'Point' ? feature.geometry.coordinates : []
  const { kind, name, pinyin, english, elevation, lng = x, lat = y } = feature.properties
  const category = landmarks[kind as keyof typeof landmarks]?.label ?? kind.replaceAll('_', ' ')
  const point = `${lat.toFixed(5)}, ${lng.toFixed(5)}`

  useEffect(() => {
    setCopyLabel('Copy coordinates')
    const close = () => onClose(null)
    const popup = new Popup({ offset: 14, closeOnClick: false, className: 'location' })
      .setLngLat([lng, lat]).setDOMContent(body).addTo(map)
    popup.on('close', close)
    return () => {
      popup.off('close', close)
      popup.remove()
    }
  }, [body, map, lng, lat, onClose])

  async function copy() {
    try {
      await navigator.clipboard.writeText(point)
      setCopyLabel('Copied')
    } catch {
      setCopyLabel('Select coordinates to copy')
    }
  }

  return createPortal(<>
    <p className="category">{category}</p>
    {name && <strong>{name}</strong>}
    {pinyin && <p lang="zh-Latn-pinyin">{pinyin}</p>}
    {english && <p>{english}</p>}
    {Number.isFinite(elevation) && <p>Elevation: {elevation.toLocaleString('en')} m</p>}
    <p className="coordinates">{point}</p>
    <button onClick={copy} aria-live="polite">
      {copyLabel === 'Copied' ? <Check size={15} /> : <Copy size={15} />}{copyLabel}
    </button>
    <a href={`https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=16/${lat}/${lng}`} target="_blank" rel="noopener noreferrer">
      <ExternalLink size={15} /> View on OpenStreetMap
    </a>
  </>, body)
}
