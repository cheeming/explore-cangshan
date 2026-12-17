import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Popup, type Map } from 'maplibre-gl'
import { Check, Copy, Mountain } from 'lucide-react'
import { category, type Place } from './places'

type Props = {
  map: Map
  place: Place
  onClose: (value: null) => void
  onRoute?: (side: 'start' | 'end') => void
  onExplore?: () => void
}

export function LocationPopup({ map, place, onClose, onRoute, onExplore }: Props) {
  const [body] = useState(() => document.createElement('div'))
  const [copyLabel, setCopyLabel] = useState('Copy coordinates')
  const { kind, name, pinyin, english, elevation, elevationSource, lng, lat } = place
  const point = `${lat.toFixed(5)}, ${lng.toFixed(5)}`

  useEffect(() => {
    setCopyLabel('Copy coordinates')
    const close = () => onClose(null)
    const popup = new Popup({ offset: 14, closeOnClick: false, focusAfterOpen: false, className: 'location' })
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
    <p className="category">{category(kind)}</p>
    {name && <strong>{name}</strong>}
    {pinyin && <p lang="zh-Latn-pinyin">{pinyin}</p>}
    {english && <p>{english}</p>}
    {elevation != null && <p>{elevationSource === 'dem' ? 'Estimated elevation: ~' : 'Elevation: '}
      {Math.round(elevation).toLocaleString('en')} m{elevationSource === 'dem' ? ' (Copernicus DEM GLO-30)' : ''}
    </p>}
    <p className="coordinates">{point}</p>
    {kind === 'peak' && onExplore &&
      <button className="explore-routes" onClick={onExplore}><Mountain size={16} /> Explore hiking routes</button>}
    {onRoute && <div className="route-actions">
      <button onClick={() => onRoute('start')}>Set start</button>
      <button onClick={() => onRoute('end')}>Set end</button>
    </div>}
    <button onClick={copy} aria-live="polite">
      {copyLabel === 'Copied' ? <Check size={15} /> : <Copy size={15} />}{copyLabel}
    </button>
  </>, body)
}
