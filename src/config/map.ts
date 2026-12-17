import { layers, namedFlavor } from '@protomaps/basemaps'
import type { MapOptions, StyleSpecification } from 'maplibre-gl'
import region from './region.json'
import { hikingStyle } from './hiking'

export const home = {
  center: { lng: 100.10, lat: 25.70 },
  zoom: 10,
  bearing: 0,
}

export const limits = {
  minZoom: 9,
  maxZoom: 18,
  maxPitch: 0,
  pitchWithRotate: false,
  touchPitch: false,
  maxBounds: [region.west, region.south, region.east, region.north],
} satisfies Partial<MapOptions>

const maps = `${location.origin}${import.meta.env.BASE_URL}maps/`
const light = namedFlavor('light')
const outdoors = {
  ...light,
  earth: '#f3f0e9', water: '#a2d3e4', ocean_label: '#367595',
  landcover: light.landcover && { ...light.landcover, forest: '#b2d6a3', farmland: '#e6edd5' },
  wood_a: '#b2d6a3', wood_b: '#a5cb9b',
  highway: '#f6b7a5', major: '#ffdb9e', other: '#d9ba95',
  minor_a: '#fffdf6', minor_casing: '#c8bdae', buildings: '#af9e8c',
  roads_label_minor: '#68594a', roads_label_major: '#63513d',
  city_label: '#31413f', city_label_halo: '#faf9f4',
}

export const style: StyleSpecification = {
  version: 8,
  glyphs: `${maps}fonts/{fontstack}/{range}.pbf`,
  sprite: `${maps}sprites/light`,
  sources: {
    route: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
    'peak-routes': { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
    landmarks: { type: 'geojson', data: `${maps}cangshan-pois.geojson` },
    contours: {
      type: 'vector',
      url: `pmtiles://${maps}cangshan-contours.pmtiles`,
      minzoom: 11,
      maxzoom: 15,
    },
    osm: {
      type: 'vector',
      url: `pmtiles://${maps}cangshan.pmtiles`,
      attribution: '<a href="https://protomaps.com" target="_blank" rel="noopener">Protomaps</a> &copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a>',
    },
  },
  layers: hikingStyle(layers('osm', outdoors, { lang: 'zh' })),
}
