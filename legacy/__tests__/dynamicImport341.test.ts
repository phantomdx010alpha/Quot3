// Version 0.1.85: the Windows 7 main bundle must turn `import('<package>')` into `require`. With Rollup's default the native import() stays and Electron 22
// cannot resolve a package from inside app.asar ("Cannot find package 'electron-updater' ..."), which broke sync sign-in, updates and PDF printing.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { rollup } from 'rollup'

const cfg = readFileSync(resolve(__dirname, '..', 'electron.vite.config.ts'), 'utf8')

describe('legacy main build: package imports are requires', () => {
  it('the main build sets dynamicImportInCjs to false (and only the main build)', () => {
    const main = cfg.slice(cfg.indexOf('main: {'), cfg.indexOf('preload: {'))
    // The real option inside rollupOptions.output, not just the comment that mentions it.
    expect(main).toMatch(/rollupOptions:\s*\{[^}]*\},\s*output:\s*\{\s*dynamicImportInCjs:\s*false\s*\}/)
    expect(cfg.slice(cfg.indexOf('preload: {'))).not.toContain('dynamicImportInCjs')
  })
  it('rollup then writes require(...) for a dynamic import of an external package', async () => {
    const b = await rollup({ input: 'entry', external: ['@supabase/supabase-js'], onwarn: () => undefined, plugins: [{ name: 'virtual', resolveId: (id) => (id === 'entry' ? id : null), load: (id) => (id === 'entry' ? "export const f = async () => (await import('@supabase/supabase-js')).createClient" : null) }] })
    const { output } = await b.generate({ format: 'cjs', dynamicImportInCjs: false })
    expect(output[0].code).toContain("require('@supabase/supabase-js')")
    expect(output[0].code).not.toContain("import('@supabase/supabase-js')")
  })
})
