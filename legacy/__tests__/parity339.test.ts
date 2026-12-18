import { beforeEach, describe, expect, it, vi } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { SWAP_MAP } from '../shims/swapMap'
import { FEATURES as LEGACY_FEATURES, IS_LEGACY as LEGACY_FLAG } from '../shims/edition'
import { aiHandlers } from '../shims/stubs/ipc/ai'
import { gamesHandlers } from '../shims/stubs/ipc/games'

// Phase 339 (M28-F10 items 5-7): the two editions must not disagree. Synthetic data only. The legacy ENGINE itself (better-sqlite3 9.x) is
// exercised by schemaGuard.test.ts / vitest.engine.config.ts; this file proves that nothing swapped sits under the shared logic.
vi.mock('better-sqlite3', () => ({ default: class {} }))

const root = resolve(__dirname, '..', '..')
const read = (p: string): string => readFileSync(resolve(root, p), 'utf8')
const KEYS = Object.keys(SWAP_MAP)

/** Transitive RELATIVE value imports of a source file (type-only imports skipped), as repo-relative paths without extension. */
function closure(entry: string): Set<string> {
  const seen = new Set<string>()
  const visit = (rel: string): void => {
    if (seen.has(rel)) return
    seen.add(rel)
    const file = [`${rel}.ts`, `${rel}.tsx`, join(rel, 'index.ts')].map((f) => resolve(root, f)).find((f) => existsSync(f))
    if (!file) return
    const src = readFileSync(file, 'utf8')
    for (const m of src.matchAll(/^\s*(?:import|export)\s+(?!type\b)[^'"\n]*?from\s+['"](\.[^'"]+)['"]|^\s*import\s+['"](\.[^'"]+)['"]/gm)) {
      const spec = (m[1] ?? m[2])!
      visit(join(dirname(rel), spec).split('\\').join('/'))
    }
  }
  visit(entry)
  return seen
}

describe('parity: shared logic is not under any swapped module', () => {
  it.each(['src/shared/calc/billTotals', 'src/main/sync/crypto'])('%s imports no module the legacy build swaps', (entry) => {
    const c = closure(entry)
    expect(c.size).toBeGreaterThanOrEqual(2)
    expect([...c].filter((m) => KEYS.includes(m))).toEqual([])
  })
})

describe('parity: computeBill gives identical totals in both editions', () => {
  beforeEach(() => vi.resetModules())
  async function totals(legacy: boolean): Promise<string> {
    vi.doMock('../../src/shared/edition', () => ({
      IS_LEGACY: legacy,
      FEATURES: legacy ? { fintray: false, ai: false, games: false, effectThemes: false } : { fintray: true, ai: true, games: true, effectThemes: true }
    }))
    const { computeBill } = await import('../../src/shared/calc/billTotals')
    const { GST, NON_GST } = await import('../../src/shared/__fixtures__/formats')
    const { row, legacyBill } = await import('../../src/shared/__fixtures__/bills')
    const bills = [
      [NON_GST, legacyBill()],
      [NON_GST, [row('A', '1.5', '3.33'), row('B', '0.1', '0.2'), row('discount', null, null, { total: '-50' }), row('C', '10', '90', { total: '875.555' })]],
      [GST, [row('Item 1', '3', '100', { gst: '18' }), row('Item 2', '2.5', '49.99', { gst: '5' }), row('Item 3', '7', '12.5', { gst: '12' })]],
      [GST, [row('Only name', null, null), row('X', '1', null), row('Y', '1000000', '0.01', { gst: '28' })]]
    ] as const
    // row ids come from a running counter in the fixtures; they differ per call, not per edition
    return JSON.stringify(bills.map(([f, r]) => computeBill(f, r))).replace(/\br\d+\b/g, 'r')
  }
  it('the invented bills produce byte-equal results with the modern and the legacy edition switches', async () => {
    const modern = await totals(false)
    const legacy = await totals(true)
    expect(legacy).toBe(modern)
    expect(modern.length).toBeGreaterThan(500)
  })
  it('the legacy-screenshot bill still totals 17226.00 (money stays decimal)', async () => {
    vi.doMock('../../src/shared/edition', () => ({ IS_LEGACY: true, FEATURES: LEGACY_FEATURES }))
    const { computeBill } = await import('../../src/shared/calc/billTotals')
    const { NON_GST } = await import('../../src/shared/__fixtures__/formats')
    const { legacyBill, LEGACY_ITEMS_TOTAL } = await import('../../src/shared/__fixtures__/bills')
    expect(JSON.stringify(computeBill(NON_GST, legacyBill()))).toContain(LEGACY_ITEMS_TOTAL)
  })
})

describe('parity: the sync seal / open (one build\'s ciphertext opens in the other)', () => {
  const KEY = Buffer.alloc(32, 7)
  const NONCE = Buffer.from('000102030405060708090a0b', 'hex')
  const SNAP = { id: 'b-1', po: '42', rows: [{ n: 'Tomato', q: '2.5', r: '40' }], note: 'Ünïcode ₹' }
  it('is the same file in both editions: the legacy swap map never replaces it or canonicalJson', () => {
    expect(KEYS.filter((k) => k.includes('sync/crypto') || k.includes('canonicalJson'))).toEqual([])
  })
  it('uses only Node built-ins that exist on Node 16 (Electron 22)', () => {
    const src = read('src/main/sync/crypto.ts')
    const mods = [...src.matchAll(/from '(node:[a-z/]+)'/g)].map((m) => m[1])
    expect(mods.sort()).toEqual(['node:crypto', 'node:zlib'])
    expect(src).not.toMatch(/subtle|webcrypto|randomUUID|structuredClone|\.at\(|toSorted|groupBy/)
  })
  // Sealed once by the modern build with the key / nonce above. Opening it is stable on every Node; the sealed string itself is NOT compared with
  // a fresh one, because deflate output may differ between zlib versions (Node 16 vs 22) without being wrong.
  const PINNED = 'Q3E1.AaBeZTEAAQIDBAUGBwgJCguz1yM8TLuLA6WHsU6zkqfVqGkE3CJeUN7mNIdGGoPoQpNU05YDxcNoWHGPOsiDIbkG+9fseHdPA4PbGBjiMmjcBr2WyA5ZjTy8uVPwcH0LB6wYfm/zPUKMrKbUO6OpGOi60DhTh6U='
  it('known-answer: a string sealed by the modern build opens to the same snapshot, and a fresh seal round-trips', async () => {
    const c = await import('../../src/main/sync/crypto')
    expect(c.open(KEY, PINNED, 'b-1', 3)).toEqual(SNAP)
    const fresh = c.seal(KEY, SNAP, 'b-1', 3, NONCE)
    expect(fresh.startsWith('Q3E1.')).toBe(true)
    expect(c.open(KEY, fresh, 'b-1', 3)).toEqual(SNAP)
  })
  it('refuses a wrong key, a different bill or revision, and a tampered string', async () => {
    const c = await import('../../src/main/sync/crypto')
    const sealed = PINNED
    expect(() => c.open(Buffer.alloc(32, 8), sealed, 'b-1', 3)).toThrow()
    expect(() => c.open(KEY, sealed, 'b-2', 3)).toThrow()
    expect(() => c.open(KEY, sealed, 'b-1', 4)).toThrow()
    expect(() => c.open(KEY, sealed.slice(0, -4) + (sealed.endsWith('AAAA') ? 'BBBB' : 'AAAA'), 'b-1', 3)).toThrow()
  })
})

describe('parity: the migration list and the schema guard', () => {
  const MIG = join(root, 'src/main/db/migrations')
  const TAGS = ['0000_init', '0001_party_import', '0002_bill_round_off', '0003_bill_free_cells', '0004_legacy_import', '0005_item_rules', '0006_shared_sync_records', '0007_customer_merge', '0008_hybrid_second_table', '0009_legacy_watch', '0010_ai_text_vectors', '0011_price_list']
  it('the shipped migrations are exactly 0000-0011 (M28 adds none) and every file exists', () => {
    const j = JSON.parse(read('src/main/db/migrations/meta/_journal.json')) as { entries: { idx: number; tag: string }[] }
    expect(j.entries.map((e) => e.tag)).toEqual(TAGS)
    for (const t of TAGS) expect(existsSync(join(MIG, `${t}.sql`)), t).toBe(true)
    expect(existsSync(join(MIG, '0012_x.sql'))).toBe(false)
  })
  // A fake connection: records every write so "refused without writing" can be asserted.
  function fakeDb(userVersion: number): { db: never; writes: string[] } {
    const writes: string[] = []
    const db = {
      pragma: (s: string) => { if (/=/.test(s)) writes.push(s); return userVersion },
      exec: (s: string) => { writes.push(s) },
      transaction: (fn: () => void) => () => { writes.push('tx'); fn() }
    }
    return { db: db as never, writes }
  }
  it('refuses a database made by a newer Quot3 before any write, and migrates an older or equal one', async () => {
    const g = await import('../shims/migrate')
    const migs = g.loadMigrations(MIG)
    expect(migs.map((m) => m.tag)).toEqual(TAGS)
    const newer = fakeDb(13)
    expect(() => g.applyMigrations(newer.db, migs)).toThrow(g.SchemaTooNewError)
    expect(() => g.getUserVersion(newer.db)).toThrow(g.SchemaTooNewError)
    expect(newer.writes).toEqual([])
    const equal = fakeDb(12)
    expect(g.applyMigrations(equal.db, migs)).toBe(0)
    expect(equal.writes).toEqual([])
    const older = fakeDb(10)
    expect(g.applyMigrations(older.db, migs)).toBe(2)
    expect(older.writes).toContain('user_version = 12')
  })
  it('a build that knows only the first 11 migrations refuses a database at 12 (a fake "newer migration")', async () => {
    const g = await import('../shims/migrate')
    const known = g.loadMigrations(MIG).slice(0, 11)
    const d = fakeDb(12)
    try { g.applyMigrations(d.db, known); throw new Error('not refused') } catch (e) { expect(g.isSchemaTooNew(e)).toBe(true); expect((e as { found: number; known: number }).found).toBe(12); expect((e as { known: number }).known).toBe(11) }
    expect(d.writes).toEqual([])
  })
})

describe('the dropped-feature register matches the flags and the stubs (design section 8)', () => {
  const REGISTER = ['fintray', 'ai', 'games', 'effectThemes']
  it('FEATURES has exactly the register names: all on in the modern edition, all off in the legacy one', () => {
    expect(Object.keys(LEGACY_FEATURES).sort()).toEqual([...REGISTER].sort())
    expect(LEGACY_FLAG).toBe(true)
    expect(Object.values(LEGACY_FEATURES)).toEqual([false, false, false, false])
    const modern = read('src/shared/edition.ts')
    expect(modern).toMatch(/IS_LEGACY: boolean = false/)
    for (const k of REGISTER) expect(modern).toMatch(new RegExp(`${k}: true`))
    expect(Object.keys(LEGACY_FEATURES)).toHaveLength((modern.match(/: true/g) ?? []).length)
  })
  it('the design register names the same four features', () => {
    const d = read('docs/MILESTONE28_DESIGN.md')
    const s = d.slice(d.indexOf('## 8. Dropped-feature register'), d.indexOf('## 9.'))
    for (const w of ['FinTray', 'local AI', 'games', '3D / shader']) expect(s).toContain(w)
  })
  it('every dropped feature has its stubs in the swap map, and every swap target exists', () => {
    const by = (p: string): string[] => KEYS.filter((k) => k.includes(p))
    expect(by('main/fintray/').length).toBe(8)
    expect(by('main/ai/').length + by('db/aiVectorRepo').length).toBe(8)
    expect(by('main/games/').length).toBe(2)
    expect(by('main/ipc/').sort()).toEqual(['src/main/ipc/ai', 'src/main/ipc/fintray', 'src/main/ipc/games'])
    expect(KEYS.filter((k) => /theme\/scenes\/sceneHost|layout\/BackgroundLayer/.test(k))).toHaveLength(2)
    for (const [k, v] of Object.entries(SWAP_MAP)) {
      expect(existsSync(resolve(root, v)), v).toBe(true)
      expect([`${k}.ts`, `${k}.tsx`, join(k, 'index.ts')].some((f) => existsSync(resolve(root, f))), k).toBe(true)
    }
  })
  it('the stub IPC handlers answer every dropped channel with the plain "not available" envelope', async () => {
    const env = { ok: false, error: { code: 'NOT_FOUND', message: 'Not available in this edition' } }
    for (const h of [aiHandlers({}), gamesHandlers({})]) {
      expect(Object.keys(h).length).toBeGreaterThan(5)
      for (const fn of Object.values(h)) expect(await fn({ junk: 1 })).toEqual(env)
    }
  })
})
