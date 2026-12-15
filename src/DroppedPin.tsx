import { useEffect, useRef } from 'react'
import { Marker, type Map } from 'maplibre-gl'
import type { Place } from './places'

type Props = {
  map: Map
  place: Place
  onMove: (position: { lng: number; lat: number }) => void
}

export function DroppedPin({ map, place, onMove }: Props) {
  const marker = useRef<Marker | null>(null)
  const onMoveRef = useRef(onMove)

  useEffect(() => { onMoveRef.current = onMove }, [onMove])

  useEffect(() => {
    const element = document.createElement('div')
    element.className = 'dropped-pin'
    element.setAttribute('role', 'img')
    element.setAttribute('aria-label', 'Dropped pin; drag to move')
    element.title = 'Drag to move pin'
    const instance = new Marker({ element, anchor: 'bottom', draggable: true })
      .setLngLat([place.lng, place.lat])
      .addTo(map)
    const moved = () => {
      const { lng, lat } = instance.getLngLat()
      onMoveRef.current({ lng, lat })
    }
    instance.on('dragend', moved)
    marker.current = instance
    return () => {
      instance.off('dragend', moved)
      instance.remove()
      marker.current = null
    }
  }, [map])

  useEffect(() => {
    marker.current?.setLngLat([place.lng, place.lat])
  }, [place.lng, place.lat])

  return null
}
