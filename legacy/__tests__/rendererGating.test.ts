// Phase 332: resolve-only bundle of the legacy RENDERER (esbuild stands in for Rollup; nothing is run) + a static scan for APIs newer than Chromium 108.
import { describe, expect, it } from 'vitest'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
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

function walk(dir: string, out: string[] = []): string[] {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n)
    if (statSync(p).isDirectory()) { if (n !== '__tests__' && n !== 'node_modules') walk(p, out) } else out.push(p)
  }
  return out
}

describe('legacy renderer bundle (resolve only)', () => {
  it('swaps the scene host, never imports three, and compiles for chrome108', async () => {
    const r = await build({
      entryPoints: [resolve(root, 'src/renderer/main.tsx')], bundle: true, write: false, platform: 'browser', format: 'esm', target: 'chrome108', packages: 'external', jsx: 'automatic',
      alias: { '@shared': resolve(root, 'src/shared'), '@renderer': resolve(root, 'src/renderer') }, plugins: [swapPlugin], metafile: true, logLevel: 'silent', outdir: resolve(root, 'legacy/out-test'),
      loader: { '.css': 'empty', '.svg': 'empty', '.png': 'empty', '.woff2': 'empty' }
    })
    const inputs = Object.keys(r.metafile.inputs)
    expect(inputs.some((f) => f.endsWith('legacy/shims/stubs/theme/BackgroundLayer.tsx'))).toBe(true)
    // BackgroundLayer was the only importer of the scene host, so with its shim in place the host is not bundled at all (the sceneHost shim is a second guard).
    expect(inputs.some((f) => /src\/renderer\/theme\/scenes\/sceneHost\.ts$/.test(f))).toBe(false)
    expect(inputs.some((f) => /src\/renderer\/components\/layout\/BackgroundLayer\.tsx$/.test(f))).toBe(false)
    const externals = Object.values(r.metafile.outputs).flatMap((o) => o.imports.map((i) => i.path))
    expect(externals.filter((p) => p === 'three' || p.startsWith('three/'))).toEqual([])
  })
})

// APIs newer than Chromium 108 (design section 2). Applied to the renderer + shared sources (tests excluded) that the legacy renderer is built from.
const NEWER_JS: readonly [string, RegExp][] = [
  ['Object.groupBy / Map.groupBy', /\b(?:Object|Map)\.groupBy\s*\(/],
  ['toSorted / toReversed / toSpliced', /\.(?:toSorted|toReversed|toSpliced)\s*\(/],
  ['Promise.withResolvers', /Promise\.withResolvers\s*\(/],
  ['Array.fromAsync', /Array\.fromAsync\s*\(/],
  ['AbortSignal.any', /AbortSignal\.any\s*\(/],
  ['URL.canParse', /URL\.canParse\s*\(/],
  ['isWellFormed / toWellFormed', /\.(?:isWellFormed|toWellFormed)\s*\(/],
  ['startViewTransition', /startViewTransition\s*\(/],
  ['Set methods (union ...)', /new Set\([^)]*\)\.(?:union|intersection|difference|symmetricDifference|isSubsetOf|isSupersetOf)\s*\(/]
]
const NEWER_CSS: readonly [string, RegExp][] = [
  ['color-mix()', /color-mix\s*\(/],
  ['light-dark()', /light-dark\s*\(/],
  ['text-wrap: balance / pretty', /text-wrap\s*:\s*(?:balance|pretty)/],
  ['@starting-style', /@starting-style/],
  ['@scope', /@scope\b/],
  ['field-sizing', /field-sizing\s*:/],
  ['anchor positioning', /anchor-name\s*:|position-anchor\s*:/]
]

describe('static scan: nothing newer than Chromium 108 in the renderer sources', () => {
  const files = [...walk(resolve(root, 'src/renderer')), ...walk(resolve(root, 'src/shared'))]
  const swapped = new Set(Object.keys(SWAP_MAP))
  const code = files.filter((f) => /\.(?:ts|tsx)$/.test(f) && !swapped.has(swapKey(root, f)))
  const css = files.filter((f) => f.endsWith('.css'))

  it('finds the sources', () => { expect(code.length).toBeGreaterThan(100) })

  it('JS / TS: none of the newer APIs', () => {
    const hits: string[] = []
    for (const f of code) {
      const text = readFileSync(f, 'utf8')
      for (const [name, re] of NEWER_JS) if (re.test(text)) hits.push(`${name}: ${f.slice(root.length + 1)}`)
    }
    expect(hits).toEqual([])
  })

  it('CSS: none of the newer features', () => {
    const hits: string[] = []
    for (const f of css) {
      const text = readFileSync(f, 'utf8')
      for (const [name, re] of NEWER_CSS) if (re.test(text)) hits.push(`${name}: ${f.slice(root.length + 1)}`)
    }
    expect(hits).toEqual([])
  })
})
