import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { StoreTx } from '../data/store'
import { enqueueManyTx } from '../sync/outbox'
import { putStatesTx } from '../sync/recordState'

const PWA = join(__dirname, '..')
function walk(dir: string, out: string[] = []): string[] {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n)
    if (statSync(p).isDirectory()) { if (n !== '__tests__') walk(p, out) } else if (/\.tsx?$/.test(n)) out.push(p)
  }
  return out
}

describe('Phase 304: IndexedDB stays inside the driver', () => {
  it('`.idb`, `indexedDB`, `IDB*` types, `objectStore` and the old request helpers appear only in data/db.ts (open + upgrade) and data/idbStore.ts', () => {
    const bad: string[] = []
    for (const f of walk(PWA)) {
      const rel = relative(PWA, f).replace(/\\/g, '/')
      if (rel === 'data/db.ts' || rel === 'data/idbStore.ts') continue
      const code = readFileSync(f, 'utf8').split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n')
      if (/\.idb\b|\bindexedDB\b|\bIDB(Key|Tx|Database|Transaction|Request|Factory|ObjectStore|Cursor)\w*|\.objectStore\(|\breqToPromise\b|\btxDone\b/.test(code)) bad.push(rel)
    }
    expect(bad).toEqual([])
  })

  it('PhoneDb no longer has an `idb` member', () => {
    const src = readFileSync(join(PWA, 'data/db.ts'), 'utf8')
    const iface = src.slice(src.indexOf('export interface PhoneDb'), src.indexOf('/** Upgrade steps by target version', src.indexOf('export interface PhoneDb')))
    expect(iface.replace(/\/\*\*.*?\*\//gs, '')).not.toMatch(/\bidb\b/) // comments may mention the old name
  })
})

/** A StoreTx that counts calls and keeps nothing: enough to prove the BATCH shape of the bulk helpers (not wall-clock). */
function counting(): { tx: StoreTx; calls: Record<string, number>; puts: number } {
  const calls: Record<string, number> = {}
  const state = { puts: 0 }
  const hit = (k: string): void => { calls[k] = (calls[k] ?? 0) + 1 }
  const tx = {
    get: async () => { hit('get'); return undefined },
    getAll: async () => { hit('getAll'); return [] },
    getAllKeys: async () => { hit('getAllKeys'); return [] },
    count: async () => { hit('count'); return 0 },
    query: async () => { hit('query'); return [] },
    put: async () => { hit('put') },
    putMany: async (_s: string, v: readonly unknown[]) => { hit('putMany'); state.puts += v.length },
    delete: async () => { hit('delete') },
    clear: async () => { hit('clear') }
  } as unknown as StoreTx
  return { tx, calls, get puts() { return state.puts } }
}

describe('Phase 304: bulk work uses a bounded number of store calls', () => {
  it('5,000 queued records = 1 getAll + 1 putMany (no per-record call)', async () => {
    const c = counting()
    await enqueueManyTx(c.tx, Array.from({ length: 5000 }, (_, i) => ({ kind: 'bill' as const, recId: `b${i}`, op: 'upsert' as const, revision: 1 })), 't')
    expect(c.calls).toEqual({ getAll: 1, putMany: 1 })
    expect(c.puts).toBe(5000)
  })

  it('5,000 remembered record states = 1 putMany', async () => {
    const c = counting()
    await putStatesTx(c.tx, Array.from({ length: 5000 }, (_, i) => ({ kind: 'bill', recId: `b${i}`, baseVersion: 1, baseHash: 'h', serverSeq: i, syncedAt: null })))
    expect(c.calls).toEqual({ putMany: 1 })
    expect(c.puts).toBe(5000)
  })
})
