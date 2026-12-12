import { existsSync, statSync } from 'node:fs'

const files = [
  'cangshan.pmtiles',
  ...['Regular', 'Medium', 'Italic'].map(weight => `fonts/Noto Sans ${weight}/0-255.pbf`),
  ...['.json', '.png', '@2x.json', '@2x.png'].map(suffix => `sprites/light${suffix}`),
]
for (const file of files) {
  if (!existsSync(`public/maps/${file}`)) {
    console.error(`Missing public/maps/${file}. Run npm run prepare:map first.`)
    process.exit(1)
  }
}

const overlay = 'public/maps/cangshan-pois.geojson'
const inputs = ['public/maps/cangshan.pmtiles', 'scripts/prepare-pois.mjs', 'src/config/landmarks.json']
if (!existsSync(overlay) || inputs.some(file => statSync(file).mtimeMs > statSync(overlay).mtimeMs)) {
  await import('./prepare-pois.mjs')
}
