import { existsSync, statSync } from 'node:fs'
import { requiredRanges, weights } from './map-assets.mjs'

const files = [
  'cangshan.pmtiles',
  ...['.json', '.png', '@2x.json', '@2x.png'].map(suffix => `sprites/light${suffix}`),
]
for (const file of files) {
  if (!existsSync(`public/maps/${file}`)) {
    console.error(`Missing public/maps/${file}. Run npm run prepare:map first.`)
    process.exit(1)
  }
}

if (process.env.npm_lifecycle_event === 'prebuild' && !existsSync('public/maps/cangshan-routing.bin')) {
  console.error('Missing walking network. Run npm run prepare:routing before building.')
  process.exit(1)
}

if (['predev', 'prebuild'].includes(process.env.npm_lifecycle_event)) {
  const contours = 'public/maps/cangshan-contours.pmtiles'
  if (!existsSync(contours)) {
    console.error('Missing contour tiles. Run npm run prepare:contours before starting the app or building.')
    process.exit(1)
  }
  const elevation = '.map-cache/cangshan-elevation.bin'
  if (existsSync(elevation) && statSync(elevation).mtimeMs > statSync(contours).mtimeMs) {
    console.error('Contour tiles are older than the prepared elevation grid. Run npm run prepare:contours.')
    process.exit(1)
  }
}

const overlay = 'public/maps/cangshan-pois.geojson'
const inputs = [
  'public/maps/cangshan.pmtiles', 'scripts/prepare-pois.mjs', 'src/config/landmarks.json',
  ...(existsSync('.map-cache/cangshan-elevation.bin') ? ['.map-cache/cangshan-elevation.bin'] : []),
]
if (!existsSync(overlay) || inputs.some(file => statSync(file).mtimeMs > statSync(overlay).mtimeMs)) {
  await import('./prepare-pois.mjs')
}

const fonts = 'public/maps/fonts'
const fontInputs = [overlay, 'scripts/prepare-fonts.mjs', 'scripts/map-assets.mjs']
const missingFonts = weights.some(weight => requiredRanges.some(start =>
  !existsSync(`${fonts}/Noto Sans ${weight}/${start}-${start + 255}.pbf`)))
if (missingFonts || !existsSync(`${fonts}/OFL.txt`) || fontInputs.some(file => statSync(file).mtimeMs > statSync(fonts).mtimeMs)) {
  await import('./prepare-fonts.mjs')
}
