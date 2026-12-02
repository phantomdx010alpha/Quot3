import { IDBFactory, IDBKeyRange } from 'fake-indexeddb'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { openPhoneDb, type PhoneDb } from '../data/db'
import { BACKUP_FORMAT, BACKUP_FORMAT_VERSION, exportBackup, importBackup } from '../data/backup'
import { setMetaValue, getMetaValue } from '../data/metaRepo'
import { getSetting, setSetting, setSecretRaw } from '../data/settingsRepo'
import { resetPhoneData } from '../data/resetData'
import { listRows, listTabs, savePriceRecord, softDeletePrice } from '../data/priceListRepo'
import { keepRefusedTx, readRefused } from '../data/priceRights'
import { withPriceOutbox } from '../sync/outbox'

;(globalThis as { IDBKeyRange?: unknown }).IDBKeyRange = IDBKeyRange
const open = (): Promise<PhoneDb> => openPhoneDb({ factory: new IDBFactory() })

// A synthetic backup in the format written BEFORE this phase (format_version 1, no Price List stores).
const OLD_FILE = JSON.stringify({
  format: BACKUP_FORMAT, format_version: 1, app_version: '0.1.40', exported_at: '2026-10-01T00:00:00.000Z',
  stores: {
    meta: [{ key: 'branch_id', value: 'br-1' }, { key: 'po_prefix', value: 'PH-' }, { key: 'po_counter', value: 7 }],
    settings: [{ key: 'theme.name', value: 'navy-ember' }],
    parties: [{ id: 'p1', name: 'Old Co', nameNorm: 'old co', name_norm: 'old co', phone: null, address: null, transport: null, createdAt: 'a', updatedAt: 'a', deletedAt: null, mergedInto: null }],
    drafts: [{ id: 'd1', base_revision: null, saved_at: 'x', bill_json: '{}' }]
  }
})

describe('Phase 302: backup over the store', () => {
  it('a file made before this phase imports, keeps the local secret, and exports again with the same rows', async () => {
    const db = await open()
    await setSecretRaw(db, 'secret.syncVaultKey', { marker: 1 })
    await setSetting(db, 'theme.name', 'other')
    const r = await importBackup(db, OLD_FILE, () => new Date('2026-12-02T00:00:00Z'))
    expect(r.counts.parties).toBe(1)
    expect(await getMetaValue(db, 'po_counter')).toBe(7)
    expect(await getSetting(db, 'theme.name')).toBe('navy-ember')
    expect(await db.store.get('settings', 'secret.syncVaultKey')).toBeTruthy()
    expect(await getMetaValue(db, 'last_import_at')).toBe('2026-12-02T00:00:00.000Z')
    const out = JSON.parse(await (await exportBackup(db, { appVersion: 't', now: () => new Date('2026-12-02T01:00:00Z') })).blob.text())
    expect(out.format_version).toBe(BACKUP_FORMAT_VERSION)
    expect(out.stores.parties).toHaveLength(1)
    expect(out.stores.settings.some((x: { key: string }) => x.key.startsWith('secret.'))).toBe(false)
  })

  it('a damaged row aborts the whole import: nothing changes', async () => {
    const db = await open()
    await setMetaValue(db, 'branch_id', 'keep-me')
    const bad = JSON.stringify({ ...JSON.parse(OLD_FILE), stores: { meta: [{ key: 'x', value: 1 }], parties: [{ name: 'no id' }] } })
    await expect(importBackup(db, bad)).rejects.toMatchObject({ code: 'bad-backup' })
    expect(await getMetaValue(db, 'branch_id')).toBe('keep-me')
    expect(await db.store.count('parties')).toBe(0)
  })
})

describe('Phase 302: reset, price list, refused', () => {
  it('reset clears the listed stores and keeps po_counter and settings', async () => {
    const db = await open()
    await setMetaValue(db, 'po_counter', 5)
    await setSetting(db, 'theme.name', 'x')
    await db.store.put('drafts', { id: 'd', base_revision: null, saved_at: 's', bill_json: '{}' })
    await resetPhoneData(db)
    expect(await db.store.count('drafts')).toBe(0)
    expect(await getMetaValue(db, 'po_counter')).toBe(5)
    expect(await getSetting(db, 'theme.name')).toBe('x')
  })

  it('price list save / soft delete cascade queue outbox rows in the same transaction; a throwing hook leaves nothing', async () => {
    const db = await open()
    const stamp = { at: '2026-12-02T00:00:00.000Z', branchId: 'b', seatNo: 1 }
    const out = withPriceOutbox({ now: () => new Date(stamp.at) })
    await savePriceRecord(db, 'price_category', { id: 'c1', name: 'C', color: null, position: 0 }, stamp, out)
    await savePriceRecord(db, 'price_tab', { id: 't1', categoryId: 'c1', name: 'T', position: 0 }, stamp, out)
    await savePriceRecord(db, 'price_row', { id: 'r1', tabId: 't1', idx: 0 }, stamp, out)
    expect((await listRows(db, 't1')).map((r) => r.id)).toEqual(['r1'])
    expect(await db.store.count('sync_outbox')).toBe(3)
    await expect(savePriceRecord(db, 'price_row', { id: 'r2', tabId: 't1', idx: 1 }, stamp, { inTx: () => { throw new Error('boom') } })).rejects.toThrow('boom')
    expect(await db.store.get('price_rows', 'r2')).toBeUndefined()
    expect(await softDeletePrice(db, 'price_category', 'c1', stamp, out)).toBe(3)
    expect(await listTabs(db, 'c1')).toEqual([])
  })

  it('keepRefusedTx works on a store transaction', async () => {
    const db = await open()
    await db.store.transaction(['meta'], 'readwrite', (tx) => keepRefusedTx(tx, { kind: 'price_row', recId: 'r1', at: 'now' }))
    expect((await readRefused(db)).map((e) => e.recId)).toEqual(['r1'])
  })
})

describe('Phase 302: the data files no longer touch IndexedDB (except the two named sync bridges)', () => {
  it('source scan', () => {
    for (const f of ['partiesRepo', 'customersRepo', 'historyRepo', 'priceListRepo', 'priceListEdit', 'seatRights', 'backup', 'resetData', 'partySearch']) {
      const src = readFileSync(join(__dirname, '..', 'data', `${f}.ts`), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
      expect(src, f).not.toMatch(/\.idb\b|\bIDB(Key|Tx|Database|Transaction)|IDBKeyRange|reqToPromise|txDone/)
    }
  })
})
