// Legacy (Windows 7) build: the SAME src/ for Electron 22.3.x (Node 16, Chromium 108). Own config, own lockfile (M28-0).
// Run from legacy/ on Node 22 (build tools only; the app runs on Electron 22's Node 16). Not built locally: GitHub builds it.
import { resolve } from 'node:path'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'
import { PROD_CSP } from '../src/main/security'
import { legacySwap } from './shims/legacySwap'
import { legacyEntry } from './shims/legacyEntry'
import { SWAP_MAP } from './shims/swapMap'

const repo = resolve(__dirname, '..')
const swap = legacySwap({ root: repo, map: SWAP_MAP })
// Phase 331: the polyfill entry runs FIRST in the main process (an import injected at the top of src/main/index.ts, no source edit).
const entry = legacyEntry({ root: repo, target: 'src/main/index', entry: 'legacy/shims/entry.ts' })
const alias = { '@shared': resolve(repo, 'src/shared') }

// Same production <meta> CSP fallback as the modern config (file:// loads).
const injectProdCsp = {
  name: 'quot3-inject-prod-csp',
  apply: 'build' as const,
  transformIndexHtml: () => [
    { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: PROD_CSP }, injectTo: 'head-prepend' as const }
  ]
}

export default defineConfig({
  main: {
    plugins: [entry, swap, externalizeDepsPlugin()],
    resolve: { alias },
    // Inputs: the main index ONLY (no AI embedWorker). Output: legacy/out/main.
    build: { outDir: resolve(__dirname, 'out/main'), target: 'node16', rollupOptions: { input: { index: resolve(repo, 'src/main/index.ts') } } }
  },
  preload: {
    plugins: [swap, externalizeDepsPlugin()],
    resolve: { alias },
    // Inputs: the main preload ONLY (no FinTray card preload). CJS output for Electron 22's sandbox (checked in Phase 331).
    build: {
      outDir: resolve(__dirname, 'out/preload'),
      target: 'node16',
      rollupOptions: { input: { index: resolve(repo, 'src/preload/index.ts') }, output: { format: 'cjs' } }
    }
  },
  renderer: {
    root: resolve(repo, 'src/renderer'),
    plugins: [swap, react(), injectProdCsp],
    resolve: { alias: { ...alias, '@renderer': resolve(repo, 'src/renderer') } },
    build: { outDir: resolve(__dirname, 'out/renderer'), target: 'chrome108' }
  }
})
