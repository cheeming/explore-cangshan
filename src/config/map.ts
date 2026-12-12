import type { StyleSpecification } from 'maplibre-gl'

export const home = {
  center: { lng: 100.10, lat: 25.70 },
  zoom: 10,
  bearing: 0,
  pitch: 0,
}

// A 512px MapLibre world at zoom 0 uses the 256px OSM tiles from zoom 1.
export const limits = { minZoom: 3, maxZoom: 18 }

export const style: StyleSpecification = {
  version: 8,
  sources: {
    osm: {
      type: 'raster',
      tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
      tileSize: 256,
      maxzoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a>',
    },
  },
  layers: [
    { id: 'background', type: 'background', paint: { 'background-color': '#e6eee6' } },
    { id: 'map', type: 'raster', source: 'osm' },
  ],
}
