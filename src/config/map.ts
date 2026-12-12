import { layers, namedFlavor } from '@protomaps/basemaps'
import type { MapOptions, StyleSpecification } from 'maplibre-gl'
import region from './region.json'

export const home = {
  center: { lng: 100.10, lat: 25.70 },
  zoom: 10,
  bearing: 0,
  pitch: 0,
}

export const limits = {
  minZoom: 9,
  maxZoom: 18,
  maxBounds: [region.west, region.south, region.east, region.north],
} satisfies Partial<MapOptions>

const maps = `${location.origin}${import.meta.env.BASE_URL}maps/`
const light = namedFlavor('light')
const outdoors = {
  ...light,
  earth: '#f3f0e9', water: '#a2d3e4', ocean_label: '#367595',
  landcover: light.landcover && { ...light.landcover, forest: '#b2d6a3', farmland: '#e6edd5' },
  wood_a: '#b2d6a3', wood_b: '#a5cb9b',
  highway: '#f6b7a5', major: '#ffdb9e', other: '#ae835e',
  city_label: '#31413f', city_label_halo: '#faf9f4',
}

export const style: StyleSpecification = {
  version: 8,
  glyphs: `${maps}fonts/{fontstack}/{range}.pbf`,
  sprite: `${maps}sprites/light`,
  sources: {
    osm: {
      type: 'vector',
      url: `pmtiles://${maps}cangshan.pmtiles`,
      attribution: '<a href="https://protomaps.com" target="_blank" rel="noopener">Protomaps</a> &copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a>',
    },
  },
  layers: layers('osm', outdoors, { lang: 'zh' }),
}
