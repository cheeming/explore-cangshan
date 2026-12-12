import { createRoot } from 'react-dom/client'
import '@fontsource-variable/manrope/index.css'
import 'maplibre-gl/dist/maplibre-gl.css'
import './index.css'
import App from './App'

createRoot(document.getElementById('root')!).render(<App />)
