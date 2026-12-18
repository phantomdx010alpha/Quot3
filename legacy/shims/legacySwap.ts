// Vite / Rollup plugin: replaces whole source modules by shims in the legacy build (M28-F0.1).
// `src/` imports by relative path, so the request is resolved to an absolute file FIRST, then looked up in the map.
import { resolve as pathResolve, sep } from 'node:path'

export interface SwapPluginOptions {
  /** Repo root (absolute). */
  root: string
  /** key: repo-relative source path without extension; value: repo-relative shim file. */
  map: Readonly<Record<string, string>>
}

const EXT = /\.(?:[cm]?[jt]sx?)$/

/** Repo-relative, forward-slash, extension- and query-stripped form of an absolute id; '' if outside root. */
export function swapKey(root: string, id: string): string {
  const clean = id.split('?')[0] ?? ''
  const base = pathResolve(root) + sep
  const abs = pathResolve(clean)
  if (!abs.startsWith(base)) return ''
  return abs.slice(base.length).split(sep).join('/').replace(EXT, '')
}

export function legacySwap(opts: SwapPluginOptions) {
  return {
    name: 'quot3-legacy-swap',
    enforce: 'pre' as const,
    async resolveId(
      this: { resolve: (s: string, i?: string, o?: Record<string, unknown>) => Promise<{ id: string } | null> },
      source: string,
      importer: string | undefined,
      options: Record<string, unknown>
    ): Promise<string | null> {
      const r = await this.resolve(source, importer, { ...options, skipSelf: true })
      if (!r) return null
      const to = opts.map[swapKey(opts.root, r.id)]
      return to ? pathResolve(opts.root, to) : null
    }
  }
}
