import { resolve } from 'node:path'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'
import { PROD_CSP } from './src/main/security'

// Production-only <meta> CSP fallback (file:// loads); dev uses the relaxed header set by main.
const injectProdCsp = {
  name: 'quot3-inject-prod-csp',
  apply: 'build' as const,
  transformIndexHtml: () => [
    { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: PROD_CSP }, injectTo: 'head-prepend' as const }
  ]
}

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin()],
    resolve: { alias: { '@shared': resolve('src/shared') } },
    // Phase 223 (M22): the AI utility-process worker is a second entry, built beside index.js as out/main/embedWorker.js.
    build: { rollupOptions: { input: { index: resolve('src/main/index.ts'), embedWorker: resolve('src/main/ai/embedWorker.ts') } } }
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    resolve: { alias: { '@shared': resolve('src/shared') } },
    // Phase 320: the FinTray alert card window has its own tiny preload, built beside index.js as out/preload/fintrayCard.js.
    build: { rollupOptions: { input: { index: resolve('src/preload/index.ts'), fintrayCard: resolve('src/preload/fintrayCard.ts') } } }
  },
  renderer: {
    root: resolve('src/renderer'),
    plugins: [react(), injectProdCsp],
    resolve: {
      alias: {
        '@renderer': resolve('src/renderer'),
        '@shared': resolve('src/shared')
      }
    }
  }
})
