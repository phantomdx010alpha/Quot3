// Phase 331: bundle-resolve check of the legacy MAIN entry with the real swap map + entry plugin (esbuild stands in for Rollup; nothing is run).
// Proves: every swapped module is taken from legacy/shims/stubs and none of the dropped native packages is referenced. (The entry-first injection is covered by legacyEntry.test.ts.)
import { describe, expect, it } from 'vitest'
import { existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { build, type Plugin } from 'esbuild'
import { swapKey } from '../shims/legacySwap'
import { SWAP_MAP } from '../shims/swapMap'

const root = resolve(__dirname, '..', '..')
const EXTS = ['.ts', '.tsx', '/index.ts', '/index.tsx']

const swapPlugin: Plugin = {
  name: 'swap',
  setup(b) {
    b.onResolve({ filter: /^\./ }, (a) => {
      const base = resolve(dirname(a.importer), a.path)
      const file = EXTS.map((e) => base + e).find((f) => existsSync(f)) ?? (existsSync(base) ? base : null)
      if (!file) return undefined
      const to = SWAP_MAP[swapKey(root, file)]
      return to ? { path: resolve(root, to) } : { path: file }
    })
  }
}

describe('legacy main bundle (resolve only)', () => {
  it('uses the stubs and references no dropped native module', async () => {
    const r = await build({
      entryPoints: [resolve(root, 'src/main/index.ts')], bundle: true, write: false, platform: 'node', format: 'cjs', target: 'node16', packages: 'external',
      alias: { '@shared': resolve(root, 'src/shared') }, plugins: [swapPlugin], metafile: true, logLevel: 'silent', outdir: resolve(root, 'legacy/out-test'),
      define: { 'import.meta.env': '{}' }
    })
    const inputs = Object.keys(r.metafile.inputs).map((p) => p.split('\\').join('/'))
    // Every swapped module resolved to its stub; none of the originals is in the graph.
    for (const [from, to] of Object.entries(SWAP_MAP)) {
      if (from === 'src/shared/edition' || from.startsWith('src/renderer/')) continue // Phase 332: renderer swaps are checked by rendererGating.test.ts
      expect(inputs.some((i) => i.endsWith(to)), `${from} -> ${to}`).toBe(true)
      expect(inputs.includes(`${from}.ts`), `${from} must not be bundled`).toBe(false)
    }
    // The other 26 FinTray files, the mail engine and the AI worker are unreachable.
    expect(inputs.filter((i) => /src\/main\/fintray\/(mail|db|import|backup|scheduler)/.test(i))).toEqual([])
    expect(inputs.some((i) => i.endsWith('src/main/ai/embedWorker.ts'))).toBe(false)
    // External requires: none of the dropped native packages.
    const text = r.outputFiles[0]!.text
    const required = new Set([...text.matchAll(/require\("([^"]+)"\)/g)].map((m) => m[1]))
    for (const bad of ['imapflow', 'mailparser', 'three', 'sharp', 'onnxruntime-node', '@huggingface/transformers']) expect(required.has(bad), bad).toBe(false)
  })
})
