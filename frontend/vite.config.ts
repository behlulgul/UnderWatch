import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'path'
import { readdir, rm } from 'fs/promises'

// Full-size item art is only used for these contraptions; the UI uses icons/items/small otherwise.
const CONTRAPTION_ICONS = ['build_target_dummy_psd.png', 'build_barricade_psd.png', 'build_mango_tree_psd.png']

/** Keeps public/ art that no screen loads out of the build, roughly halving the packaged exe. */
function pruneUnusedAssets(): Plugin {
  let iconsDir = ''
  return {
    name: 'prune-unused-assets',
    apply: 'build',
    configResolved(config) {
      iconsDir = path.resolve(config.root, config.build.outDir, 'icons')
    },
    async closeBundle() {
      for (const dir of ['portraits', 'synergyicons']) {
        await rm(path.join(iconsDir, dir), { recursive: true, force: true })
      }
      const itemsDir = path.join(iconsDir, 'items')
      for (const entry of await readdir(itemsDir, { withFileTypes: true })) {
        if (entry.isFile() && !CONTRAPTION_ICONS.includes(entry.name)) await rm(path.join(itemsDir, entry.name))
      }
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), pruneUnusedAssets()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  server: {
    port: 5173,
    proxy: {
      // Proxy API requests to Flask backend
      '/api': {
        target: 'http://localhost:3000',
        changeOrigin: true,
      },
      // Proxy WebSocket connections to Flask backend
      '/socket.io': {
        target: 'http://localhost:3000',
        ws: true,
        changeOrigin: true,
      },
      // Proxy GSI upload endpoint
      '/upload': {
        target: 'http://localhost:3000',
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
})

