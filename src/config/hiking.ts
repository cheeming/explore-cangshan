import type { ExpressionSpecification, LayerSpecification, Map } from 'maplibre-gl'
import landmarks from './landmarks.json'
import { steepnessColors } from '../steepness'

// Draw at twice the display resolution, keeping the map independent of icon services.
const icons = {
  summit: ['#9b4428', 'M2 17 10 3 18 17Z M6 10.5 9 11.5 11 9 14 10.5'],
  temple: ['#a94b30', 'M10 3V5 M4 8 10 5 16 8 M3 11 10 8 17 11 M6 12V16 M10 12V16 M14 12V16 M4 16H16'],
  view: ['#624399', 'M3 10Q10 1 17 10Q10 19 3 10Z M12 10A2 2 0 1 1 8 10A2 2 0 1 1 12 10'],
  sight: ['#995072', 'M10 3 12 8 17 8 13 11.5 14.5 16.5 10 13.5 5.5 16.5 7 11.5 3 8 8 8Z'],
  water: ['#166ca5', 'M10 3Q5 9 5 11A5 5 0 0 0 15 11Q15 9 10 3Z'],
  tent: ['#15634e', 'M8 4 16 16H4L12 4 M8 16 10 12 12 16'],
  hut: ['#15634e', 'M3 10 10 4 17 10 M5 9V16H15V9 M9 16V12H11V16'],
}

export function addLandmarkIcons(map: Map) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 44
  const ctx = canvas.getContext('2d')!
  ctx.scale(2, 2)
  ctx.translate(1, 1)
  ctx.lineJoin = ctx.lineCap = 'round'
  for (const [name, [color, path]] of Object.entries(icons)) {
    ctx.clearRect(-1, -1, 22, 22)
    const summit = name === 'summit'
    const shape = new Path2D(summit ? 'M1 17 10 2 19 17Z' : 'M20 10A10 10 0 1 1 0 10A10 10 0 1 1 20 10')
    ctx.fillStyle = color
    ctx.fill(shape)
    ctx.strokeStyle = '#fff'
    ctx.lineWidth = 1.6
    ctx.stroke(shape)
    ctx.stroke(new Path2D(path))
    map.addImage(`hike-${name}`, ctx.getImageData(0, 0, 44, 44), { pixelRatio: 2 })
  }
}

export function hikingStyle(base: LayerSpecification[]): LayerSpecification[] {
  // Use the extracted settlement names instead of drawing two sets of place labels.
  base = base.filter(layer => layer.id !== 'places_locality' && layer.id !== 'places_subplace')
  for (const layer of base) {
    if (layer.id === 'pois' && layer.type === 'symbol' && layer.filter) {
      const original = layer.filter as ExpressionSpecification
      layer.filter = ['all', original, ['!', ['in', ['get', 'kind'], ['literal', Object.keys(landmarks)]]]]
    }
    if (layer.id === 'roads_labels_minor') layer.minzoom = 13
    if (layer.id === 'water_stream' && layer.type === 'line') {
      layer.minzoom = 12
      layer.paint = { 'line-color': '#559dc1', 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 0.7, 17, 2] }
    }
  }
  const contours = [
    {
      id: 'contours-minor', type: 'line', source: 'contours', 'source-layer': 'contours', minzoom: 13,
      filter: ['==', ['get', 'index'], false],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': '#ad8965', 'line-opacity': 0.45,
        'line-width': ['interpolate', ['linear'], ['zoom'], 13, 0.55, 16, 0.8],
      },
    },
    {
      id: 'contours-index', type: 'line', source: 'contours', 'source-layer': 'contours', minzoom: 11,
      filter: ['==', ['get', 'index'], true],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': '#936b47', 'line-opacity': 0.7,
        'line-width': ['interpolate', ['linear'], ['zoom'], 11, 0.9, 16, 1.4],
      },
    },
    {
      id: 'contours-labels', type: 'symbol', source: 'contours', 'source-layer': 'contours', minzoom: 11,
      filter: ['==', ['get', 'index'], true],
      layout: {
        'symbol-placement': 'line',
        'symbol-spacing': 250,
        'text-field': ['concat', ['to-string', ['get', 'elevation']], ' m'],
        'text-font': ['Noto Sans Medium'],
        'text-size': ['interpolate', ['linear'], ['zoom'], 11, 10, 15, 12],
        'text-max-angle': 30,
        'text-keep-upright': true,
        'text-padding': 3,
        'text-allow-overlap': false,
        'text-ignore-placement': false,
      },
      paint: {
        'text-color': '#795536',
        'text-halo-color': '#fffdf6',
        'text-halo-width': 1.4,
      },
    },
  ] as LayerSpecification[]
  const water = base.findIndex(layer => layer.id === 'water')
  base.splice(water < 0 ? base.findIndex(layer => layer.type === 'symbol') : water, 0, ...contours)
  // Preserve the basemap's label order, with footpaths above roads but below text.
  base.splice(base.findIndex(layer => layer.type === 'symbol'), 0, {
    id: 'footpaths', type: 'line', source: 'osm', 'source-layer': 'roads', minzoom: 12,
    filter: ['all', ['==', 'kind', 'path'], ['in', 'kind_detail', 'path', 'footway', 'steps', 'bridleway']],
    paint: {
      'line-color': '#ac522b', 'line-dasharray': [3, 2],
      'line-width': ['interpolate', ['linear'], ['zoom'], 12, 1, 15, 1.6, 18, 2.5],
    },
  }, {
    id: 'peak-routes-outline', type: 'line', source: 'peak-routes',
    paint: {
      'line-color': '#fffdf6',
      'line-width': ['case', ['==', ['get', 'selected'], true], 9, 5],
      'line-opacity': 0.92,
    },
  }, {
    id: 'peak-routes-line', type: 'line', source: 'peak-routes',
    paint: {
      'line-color': [
        'case',
        ['==', ['get', 'selected'], true],
        ['match', ['get', 'steepness'],
          'gentle', steepnessColors.gentle,
          'moderate', steepnessColors.moderate,
          'steep', steepnessColors.steep,
          'very-steep', steepnessColors['very-steep'],
          'extreme', steepnessColors.extreme,
          steepnessColors.unknown],
        ['get', 'color'],
      ],
      'line-width': ['case', ['==', ['get', 'selected'], true], 6, 3],
      'line-opacity': ['case', ['==', ['get', 'selected'], true], 1, 0.76],
    },
  }, {
    id: 'route-outline', type: 'line', source: 'route',
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-width': 8, 'line-color': '#fff' },
  }, {
    id: 'route-line', type: 'line', source: 'route',
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-width': 5, 'line-color': '#5841c9' },
  })
  base.push({
    id: 'landmarks', type: 'symbol', source: 'landmarks',
    filter: ['all', ['has', 'icon'], ['>=', ['zoom'], ['get', 'minZoom']]],
    layout: {
      'symbol-sort-key': ['-', ['*', ['get', 'minZoom'], 10000], ['coalesce', ['get', 'elevation'], 0]],
      'icon-image': ['get', 'icon'],
      'icon-size': ['interpolate', ['linear'], ['zoom'], 10, 0.85, 14, 1],
      'text-font': ['Noto Sans Medium'],
      'text-field': ['format', ['coalesce', ['get', 'name'], ''], {},
        ['case', ['has', 'pinyin'], ['concat', '\n', ['get', 'pinyin']], ''],
        { 'font-scale': 0.92 },
        ['case', ['has', 'elevation'], ['concat', '\n', ['number-format', ['get', 'elevation'], { locale: 'en' }], ' m'], ''],
        { 'font-scale': 0.86 }],
      'text-size': ['interpolate', ['linear'], ['zoom'], 10, 12, 16, 14],
      'text-variable-anchor': ['right', 'left', 'top', 'bottom'],
      'text-justify': 'auto', 'text-radial-offset': 0.95, 'text-max-width': 8,
      'text-optional': true,
    },
    paint: {
      'text-color': ['case', ['==', ['get', 'kind'], 'peak'], '#6d301a', '#293735'],
      'text-halo-color': '#fffdf6', 'text-halo-width': 1.6,
    },
  })
  base.push({
    id: 'settlements', type: 'symbol', source: 'landmarks',
    filter: ['all', ['!', ['has', 'icon']], ['>=', ['zoom'], ['get', 'minZoom']]],
    layout: {
      'symbol-sort-key': ['get', 'minZoom'],
      'text-font': ['Noto Sans Medium'],
      'text-field': ['format', ['get', 'name'], {},
        ['case', ['has', 'pinyin'], ['concat', '\n', ['get', 'pinyin']], ''], { 'font-scale': 0.88 }],
      'text-size': ['match', ['get', 'kind'], 'city', 19, 'town', 15, 'village', 13, 12],
      'text-variable-anchor': ['center', 'top', 'bottom', 'right', 'left'],
      'text-padding': 4,
    },
    paint: { 'text-color': '#31413f', 'text-halo-color': '#fffdf6', 'text-halo-width': 1.5 },
  })
  return base
}
