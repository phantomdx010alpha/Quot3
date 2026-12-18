import { describe, expect, it } from 'vitest'
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createRequire } from 'node:module'
import { build, transform } from 'esbuild'
import { installPolyfills } from '../shims/polyfills'
import * as modernCrypto from '../../src/main/sync/crypto'
import { createRecordApplierV2 } from '../../src/main/sync/recordApplierV2'

const root = resolve(__dirname, '..', '..')
describe('the supabase client is wired by the global WebSocket (polyfilled), never by a transport option', () => {
  it('the polyfill puts the ws class on globalThis.WebSocket when Node has none (so realtime-js finds it at load time)', () => {
    const target: Record<string, unknown> = {}
    class W {}
    installPolyfills(target, { undici: { fetch() {}, Headers: class {}, Request: class {}, Response: class {} }, ws: W, v8: { serialize: () => new Uint8Array(), deserialize: () => 0 } })
    expect(target['WebSocket']).toBe(W)
  })
  it('only sharedTransport imports supabase-js, lazily, and passes no realtime.transport (realtime-js 2.11.2 would then skip its socket handlers)', () => {
    const files: string[] = []
    const walk = (d: string): void => { for (const e of readdirSync(d, { withFileTypes: true })) { const p = join(d, e.name); if (e.isDirectory()) { if (e.name !== '__tests__') walk(p) } else if (/\.tsx?$/.test(p)) files.push(p) } }
    walk(join(root, 'src/main'))
    const users = files.filter((f) => /from 'supabase-js'|@supabase\/supabase-js/.test(readFileSync(f, 'utf8').replace(/from '@supabase\/supabase-js'/g, "from 'supabase-js'")) || readFileSync(f, 'utf8').includes('@supabase/supabase-js'))
    const rel = users.map((f) => f.slice(root.length + 1).split('\\').join('/'))
    expect(rel.filter((f) => !f.endsWith('sync/sharedTransport.ts') && !f.includes('__tests__'))).toEqual([])
    const src = readFileSync(join(root, 'src/main/sync/sharedTransport.ts'), 'utf8')
    expect(src).toContain("await import('@supabase/supabase-js')")
    expect(src).not.toMatch(/import .* from '@supabase\/supabase-js'/)
    expect(src).not.toMatch(/transport\s*:/)
  })
})

describe('interop: crypto built for Node 16 matches the modern source, both directions', () => {
  it('a bill sealed by one opens in the other and the sealed text is identical', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'quot3-interop-'))
    try {
      const out = join(dir, 'crypto16.cjs')
      const r = await build({ entryPoints: [join(root, 'src/main/sync/crypto.ts')], bundle: true, platform: 'node', format: 'cjs', target: 'node16', outfile: out, write: false, logLevel: 'silent' })
      writeFileSync(out, r.outputFiles[0]!.text)
      const legacy = createRequire(import.meta.url)(out) as typeof modernCrypto
      const key = Buffer.alloc(32, 7)
      const nonce = Buffer.alloc(12, 3)
      const snap = { total: '1180.00', rows: [{ n: 'Pipe', q: 2 }], note: 'naïve ₹' }
      const a = modernCrypto.seal(key, snap, 'bill-1', 4, nonce)
      const b = legacy.seal(key, snap, 'bill-1', 4, nonce)
      expect(b).toBe(a)
      expect(legacy.open(key, a, 'bill-1', 4)).toEqual(snap)
      expect(modernCrypto.open(key, b, 'bill-1', 4)).toEqual(snap)
      expect(() => legacy.open(key, a, 'bill-1', 5)).toThrow()
      const salt = Buffer.alloc(16, 9).toString('base64')
      expect((await legacy.deriveKey('pass', salt, 2000)).equals(await modernCrypto.deriveKey('pass', salt, 2000))).toBe(true)
    } finally { rmSync(dir, { recursive: true, force: true }) }
  })
})

describe('the sync code parses for Node 16', () => {
  it('every non-test file of src/main/sync and the master client transforms for target node16', async () => {
    const files: string[] = []
    const walk = (d: string): void => { for (const e of readdirSync(d, { withFileTypes: true })) { const p = join(d, e.name); if (e.isDirectory()) { if (e.name !== '__tests__') walk(p) } else if (p.endsWith('.ts')) files.push(p) } }
    walk(join(root, 'src/main/sync'))
    expect(files.length).toBeGreaterThan(20)
    for (const f of files) await expect(transform(readFileSync(f, 'utf8'), { loader: 'ts', target: 'node16' })).resolves.toBeTruthy()
  })
})

describe('records the legacy edition does not understand are skipped, never applied or deleted', () => {
  it('FinTray kinds and an unknown future kind answer "unsupported"', () => {
    const touched: string[] = []
    const trap = new Proxy({}, { get: (_t, k) => { touched.push(String(k)); return () => { throw new Error('must not be called') } } })
    const ap = createRecordApplierV2({ repo: trap, bills: trap, outbox: trap, localBranchId: () => 'b', branches: () => [], rememberBase: () => {}, log: { info() {}, warn() {}, error() {} } } as never, { newId: () => 'id' })
    for (const kind of ['fintray_txn', 'fintray_meta', 'some_future_kind']) {
      expect(ap.apply({ kind, recId: 'r', data: {} } as never, { fromBranch: null, offsetMs: null })).toBe('unsupported')
    }
    expect(touched).toEqual([])
  })
})
