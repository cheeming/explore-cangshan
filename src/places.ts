import landmarks from './config/landmarks.json'
import region from './config/region.json'

export type Place = {
  kind: string
  lng: number
  lat: number
  name?: string
  english?: string
  pinyin?: string
  elevation?: number
  elevationSource?: 'osm' | 'dem'
}

export function category(kind: string) {
  if (kind === 'pin') return 'Dropped pin'
  if (kind === 'coordinates') return 'Coordinates'
  return landmarks[kind as keyof typeof landmarks]?.label ?? kind.replaceAll('_', ' ')
}

function normalize(value: string) {
  return value.normalize('NFKD').toLowerCase().replace(/[\p{M}\p{P}\s]/gu, '')
}

export function indexPlaces(places: Place[]) {
  return places.flatMap(place => {
    if (!place.name) return []
    const names = [place.name, place.pinyin, place.english].filter(name => name !== undefined)
    if (place.kind === 'village' || place.kind === 'hamlet') {
      const village = place.name.replace(/村$/, '')
      names.push(village, `${village}村`)
    }
    return [{ place, names: names.map(normalize) }]
  })
}

export type PlaceIndex = ReturnType<typeof indexPlaces>

export function searchPlaces(index: PlaceIndex, input: string): Place[] {
  const pair = input.trim().match(/^([+-]?\d+(?:\.\d+)?)\s*(?:[,，]|\s)\s*([+-]?\d+(?:\.\d+)?)$/)
  if (pair) {
    const lat = Number(pair[1]), lng = Number(pair[2])
    if (lat < region.south || lat > region.north || lng < region.west || lng > region.east) return []
    return [{ kind: 'coordinates', lat, lng }]
  }

  const query = normalize(input)
  if (!query) return []
  const results: { place: Place; score: number }[] = []
  for (const { place, names } of index) {
    const score = Math.min(...names.map(name => name === query ? 0 : name.startsWith(query) ? 1 : name.includes(query) ? 2 : 3))
    if (score < 3) results.push({ place, score })
  }
  return results.sort((a, b) => a.score - b.score).slice(0, 8).map(result => result.place)
}
