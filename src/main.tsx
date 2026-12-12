import { createRoot } from 'react-dom/client'
import { addProtocol } from 'maplibre-gl'
import { Protocol } from 'pmtiles'
import '@fontsource-variable/manrope/index.css'
import 'maplibre-gl/dist/maplibre-gl.css'
import './index.css'
import App from './App'

addProtocol('pmtiles', new Protocol().tile)
createRoot(document.getElementById('root')!).render(<App />)
