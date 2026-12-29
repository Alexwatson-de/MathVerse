import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Cross-origin isolation lets the speech worker use WebAssembly threads (SharedArrayBuffer), which makes the
// natural voice about twice as fast. 'credentialless' isolates Chrome, Edge and Firefox; Safari does not support
// it, ignores it, and runs the voice single-threaded (require-corp made Safari block the app's own workers).
const isolation = { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'credentialless' }

export default defineConfig({
  base: './',
  plugins: [react()],
  optimizeDeps: { include: ['mathjs', 'phonemizer'] },
  worker: { format: 'es' },
  build: { chunkSizeWarningLimit: 1000 },
  server: { headers: isolation },
  preview: { headers: isolation },
})
