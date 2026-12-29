import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
export default defineConfig({
  base: './',
  plugins: [react()],
  optimizeDeps: { include: ['mathjs'] },
  worker: { format: 'es' },
  build: { chunkSizeWarningLimit: 1000 },
})
