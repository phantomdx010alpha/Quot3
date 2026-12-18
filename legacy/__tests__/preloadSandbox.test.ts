// Phase 331: the legacy preload must be a sandbox-safe CJS bundle for Electron 22 (it may only require `electron`).
import { describe, expect, it } from 'vitest'
import { resolve } from 'node:path'
import { build } from 'esbuild'

const root = resolve(__dirname, '..', '..')

describe('legacy preload', () => {
  it('bundles to CJS that requires nothing but electron', async () => {
    const r = await build({
      entryPoints: [resolve(root, 'src/preload/index.ts')], bundle: true, write: false, platform: 'node', format: 'cjs', target: 'node16', external: ['electron'], logLevel: 'silent',
      alias: { '@shared': resolve(root, 'src/shared') }, metafile: true
    })
    const out = r.outputFiles[0]!.text
    const required = [...out.matchAll(/require\("([^"]+)"\)/g)].map((m) => m[1])
    expect(new Set(required)).toEqual(new Set(['electron']))
    expect(out).not.toMatch(/require\("(?:node:)?(?:fs|path|os|child_process|crypto|zod)/)
  })
})
