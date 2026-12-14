import { useRef, useState } from 'react'
import { MapPin, Search, X } from 'lucide-react'
import { category, searchPlaces, type Place, type PlaceIndex } from './places'

type Props = { index: PlaceIndex | null; onSelect: (place: Place) => void }

export function PlaceSearch({ index, onSelect }: Props) {
  const input = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const expanded = open && query.trim() !== ''
  const matches = expanded ? searchPlaces(index ?? [], query) : []

  function select(place: Place) {
    setOpen(false)
    input.current?.blur()
    onSelect(place)
  }

  return (
    <div className="place-search panel" role="search" onBlur={e => {
      if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false)
    }}>
      <div className="search-field">
        <Search size={20} aria-hidden />
        <input ref={input} type="text" role="combobox" aria-label="Search places or coordinates"
          placeholder="Search places or coordinates" autoComplete="off" enterKeyHint="search"
          aria-autocomplete="list" aria-expanded={expanded} aria-controls="place-results"
          aria-activedescendant={matches[active] ? `place-${active}` : undefined}
          value={query} onFocus={e => { e.target.select(); setOpen(true) }} onChange={e => {
            setQuery(e.target.value)
            setActive(0)
            setOpen(true)
          }} onKeyDown={e => {
            if (e.nativeEvent.isComposing) return
            if (e.key === 'Escape') input.current?.blur()
            if (e.key === 'Enter' && matches[active]) {
              e.preventDefault()
              select(matches[active])
            }
            if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && matches.length) {
              e.preventDefault()
              const next = (active + (e.key === 'ArrowDown' ? 1 : -1) + matches.length) % matches.length
              setActive(next)
              document.getElementById(`place-${next}`)?.scrollIntoView({ block: 'nearest' })
            }
          }} />
        {query && <button aria-label="Clear search" onClick={() => {
          setQuery('')
          input.current?.focus()
        }}><X size={18} /></button>}
      </div>
      <div id="place-results" role="listbox" aria-label="Matching places" hidden={!expanded}>
        {matches.map((place, i) => (
          <button key={i} id={`place-${i}`} role="option" tabIndex={-1} aria-selected={i === active}
            onMouseDown={event => event.preventDefault()} onClick={() => select(place)}>
            <MapPin size={17} aria-hidden />
            <span>
              <strong>{place.name || 'Coordinates'}</strong> {place.pinyin || place.english}
              <small>{place.name && `${category(place.kind)} · `}{place.lat.toFixed(5)}, {place.lng.toFixed(5)}</small>
            </span>
          </button>
        ))}
      </div>
      {expanded && !matches.length && <p role="status">{!index ? 'Loading places…' :
        /\d.*[,，\s].*\d/.test(query) ? 'Enter latitude, longitude within the Dali region.' : 'No matching places in this region.'}</p>}
    </div>
  )
}
