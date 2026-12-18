// Vite / Rollup plugin: puts `import '<entry>'` at the very top of ONE module (the main index) so the polyfills run first,
// without editing src/main/index.ts (M28 rule 1.3 / 1.4). Rollup keeps side-effect imports in source order.
import { resolve as pathResolve } from 'node:path'
import { swapKey } from './legacySwap'

export interface EntryPluginOptions {
  /** Repo root (absolute). */
  root: string
  /** Repo-relative module that gets the import, without extension (e.g. 'src/main/index'). */
  target: string
  /** Repo-relative file to import first (e.g. 'legacy/shims/entry.ts'). */
  entry: string
}

export function legacyEntry(opts: EntryPluginOptions) {
  const entryAbs = pathResolve(opts.root, opts.entry).split('\\').join('/')
  return {
    name: 'quot3-legacy-entry',
    enforce: 'pre' as const,
    transform(code: string, id: string): { code: string; map: null } | null {
      if (swapKey(opts.root, id) !== opts.target) return null
      return { code: `import ${JSON.stringify(entryAbs)};\n${code}`, map: null }
    }
  }
}
