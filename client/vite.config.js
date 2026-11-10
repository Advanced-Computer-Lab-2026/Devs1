import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import workspacePreloadManifest from './build/workspacePreloadManifest.mjs'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), workspacePreloadManifest()],
})
