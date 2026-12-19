import { defineConfig } from 'vite'
import { clickhouse } from './scripts/clickhouse.mjs'
import react from '@vitejs/plugin-react'
export default defineConfig(({ mode }) => ({
  plugins: [
    react(),
    {
      name: 'trama-clickhouse',
      configureServer(server) {
        server.middlewares.use(clickhouse)
      },
      configurePreviewServer(server) {
        server.middlewares.use(clickhouse)
      },
    },
  ],
  base: './',
  build: {
    target: 'es2022',
    outDir: mode === 'portable' ? 'dist/portable' : 'dist/app',
    assetsInlineLimit: mode === 'portable' ? 150000 : 4096,
    copyPublicDir: mode !== 'portable',
    cssCodeSplit: mode !== 'portable',
    rolldownOptions: {
      input: mode === 'portable' ? 'index.html' : ['index.html', 'demo.html'],
      output: { codeSplitting: mode !== 'portable' },
    },
    chunkSizeWarningLimit: 1600,
  },
  server: { watch: { ignored: ['**/dist/**', '**/benchmarks/**', '**/test-results/**'] } },
}))
