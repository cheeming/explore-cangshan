import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig(({ command, isPreview, mode }) => {
  const productionPath = loadEnv(mode, '.', 'VITE_').VITE_BASE_PATH ?? '/cangshan/'
  const base = command === 'build' || isPreview ? productionPath : '/'
  if (!/^\/(?:[a-zA-Z0-9_-]+\/)*$/.test(base)) {
    throw new Error('VITE_BASE_PATH must be an absolute directory path like /cangshan/')
  }
  return { base, plugins: [react()] }
})
