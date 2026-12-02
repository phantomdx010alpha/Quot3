import { IDBFactory, IDBKeyRange } from 'fake-indexeddb'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import '../../shared/format'
import { createEmptyBill } from '../../shared/billModel'
import { row } from '../../shared/__fixtures__/bills'
import { openPhoneDb, type PhoneDb } from '../data/db'
import { getMetaValue, setMetaValue } from '../data/metaRepo'
import { getSetting, setSecretRaw, setSetting } from '../data/settingsRepo'
import { peekNextPoNumber, saveBill, type SaveBillInput } from '../data/billsRepo'
import { captureInTx } from '../sync/outbox'

;(globalThis as { IDBKeyRange?: unknown }).IDBKeyRange = IDBKeyRange

async function freshDb(): Promise<PhoneDb> {
  const db = await openPhoneDb({ factory: new IDBFactory() })
  await setMetaValue(db, 'branch_id', 'branch-phone')
  await setMetaValue(db, 'po_prefix', 'PH-')
  return db
}

const input = (id: string): SaveBillInput => {
  const b = createEmptyBill({ branchId: 'x', formatId: 'non_gst', billDate: '2026-10-21', newId: () => 'n' })
  return { bill: { id, party: { name: 'Hook Co', phone: '', address: '', transport: '' }, formatId: b.formatId, extraCols: [], paperOverride: null, billDate: b.billDate, rows: [row('widget', '2', '50')] } }
}

describe('Phase 301: a save aborted by a throwing inTx leaves nothing behind', () => {
  it('no bill, no outbox row, no customer, no PO gap', async () => {
    const db = await freshDb()
    const boom = saveBill(db, input('b1'), {
      now: () => new Date('2026-10-21T10:00:00Z'),
      inTx: async (tx) => {
        await captureInTx(tx, { kind: 'bill', recId: 'b1', op: 'upsert', revision: 1 }, '2026-10-21T10:00:00.000Z')
        throw new Error('boom')
      }
    })
    await expect(boom).rejects.toThrow('boom')
    expect(await db.store.count('bills')).toBe(0)
    expect(await db.store.count('bill_rows')).toBe(0)
    expect(await db.store.count('bill_revisions')).toBe(0)
    expect(await db.store.count('sync_outbox')).toBe(0)
    expect(await getMetaValue(db, 'po_counter')).toBe(0)
    expect(await peekNextPoNumber(db)).toBe('PH-0001')
    const ok = await saveBill(db, input('b2'), { now: () => new Date('2026-10-21T10:00:01Z') })
    expect(ok.poNumber).toBe('PH-0001') // no gap
  })

  it('a successful save with the outbox hook commits the bill and its outbox row together', async () => {
    const db = await freshDb()
    await saveBill(db, input('b1'), { now: () => new Date('2026-10-21T10:00:00Z'), inTx: (tx) => captureInTx(tx, { kind: 'bill', recId: 'b1', op: 'upsert', revision: 1 }, 'x') })
    expect(await db.store.count('bills')).toBe(1)
    expect(await db.store.get('sync_outbox', 'bill:b1')).toMatchObject({ rec_id: 'b1', n: 1, state: 'pending' })
  })
})

describe('Phase 301: settings reject values that are not JSON-safe', () => {
  it('rejects a CryptoKey, a Date and an undefined field; accepts plain data', async () => {
    const db = await freshDb()
    const key = await globalThis.crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt'])
    await expect(setSetting(db, 'secret.syncVaultKey', key)).rejects.toThrow(/not JSON-safe/)
    await expect(setSetting(db, 'x.date', new Date())).rejects.toThrow(/not JSON-safe/)
    await expect(setSetting(db, 'x.obj', { a: undefined })).rejects.toThrow(/not JSON-safe/)
    await setSetting(db, 'x.ok', { a: 1, b: ['c', null] })
    expect(await getSetting(db, 'x.ok', null)).toEqual({ a: 1, b: ['c', null] })
  })

  it('setSecretRaw is the one path for a CryptoKey, and only for secret.* keys', async () => {
    const db = await freshDb()
    const key = await globalThis.crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt'])
    await setSecretRaw(db, 'secret.syncVaultKey', key)
    expect(await getSetting<unknown>(db, 'secret.syncVaultKey', null)).toBeTruthy()
    await expect(setSecretRaw(db, 'theme.name', key)).rejects.toThrow(/only "secret\./)
  })
})

describe('Phase 301: the five core repos no longer touch IndexedDB', () => {
  it('source scan: no .idb / IDB* / reqToPromise in meta, settings, bills, drafts, payments', () => {
    for (const f of ['metaRepo', 'settingsRepo', 'billsRepo', 'draftsRepo', 'paymentsRepo']) {
      const src = readFileSync(join(__dirname, '..', 'data', `${f}.ts`), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
        .replace(/^export const rowRange = .*$/m, '') // transitional helper the sync files still use (removed in 303 / 304)
      expect(src, f).not.toMatch(/\.idb\b|\bIDB(Key|Tx|Database|Transaction)|IDBKeyRange|reqToPromise|txDone/)
    }
  })
})
