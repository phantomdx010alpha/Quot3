// Phase 318 tests: the importer with a tiny SYNTHETIC old-format database (invented names and amounts only).
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openFintrayDb, type FintrayDb } from '../../db/open'
import * as repo from '../../db/repo'
import { loadRules } from '../../rulesFile'
import { APP_PASSWORD_NOTE, createFintrayImporter, FintrayImportError, type FintrayImporterDeps } from '../importer'
import { mapOldConfig, type FintrayImportedSettings } from '../settingsMap'

const T = Date.UTC(2026, 10, 20, 9, 0, 0)
const sha = (s: string): string => createHash('sha256').update(s).digest('hex')
let root: string
let srcDir: string
let db: FintrayDb
let saved: FintrayImportedSettings | null
let settingsExist: boolean

const CONFIG = {
  version: 1,
  mail: { host: 'imap.example.com', port: 993, secure: true, user: 'Owner@Example.com', folder: 'INBOX', senders: ['alerts@bank.example'], requireAuthPass: true, appPassword: 'should-never-be-copied', password: 'nope' },
  alerts: { style: 'both', highlightRupees: 25000, dailySummary: { enabled: true, time: '20:30' } },
  app: { autoStart: false, startHidden: false, dataDir: 'D:\\old' },
  accounts: [{ last4: '1234', nickname: 'Shop', includeInTotals: true }, { last4: '1234', nickname: 'dup' }, { last4: '12' }],
  backup: { keep: 7 }, backfill: { sinceDate: '2025-06-01' }, totals: { excludeDuplicates: true }
}
const RULES = { version: 1, aliases: [{ match: 'acme', name: 'ACME Ltd' }], categoryRules: [{ match: 'acme', field: 'counterparty', category: 'Sales' }] }

function email(d: FintrayDb, n: number, over: Record<string, unknown> = {}): number {
  const r = d.prepare(`INSERT INTO raw_emails(account_key,folder,uid,uidvalidity,message_id,sha256,received_at,from_addr,subject,auth_result,body_text,raw,class,parse_status,parser_version,created_at)
    VALUES(@account_key,'INBOX',@uid,7,@message_id,@sha256,@received_at,'alerts@bank.example',@subject,'pass',@body_text,@raw,@class,'ok',1,@created_at)`)
    .run({ account_key: 'owner@example.com', uid: n, message_id: `<s${n}@x>`, sha256: sha(`mail${n}`), received_at: T + n * 1000, subject: `Alert ${n}`, body_text: `body ${n}`, raw: Buffer.from(`raw${n}`), class: 'txn', created_at: T + n, ...over })
  return Number(r.lastInsertRowid)
}
function txn(d: FintrayDb, emailId: number, n: number, over: Record<string, unknown> = {}): number {
  const r = d.prepare(`INSERT INTO transactions(email_id,template,direction,kind,amount_paise,occurred_at,time_source,account_last4,counterparty,ref_id,fingerprint,parse_status,parser_version,created_at,dup_of,reversal_of)
    VALUES(@email_id,'t1',@direction,'UPI',@amount,@at,'body','1234',@cp,@ref,@fp,'ok',1,@created_at,@dup_of,@reversal_of)`)
    .run({ email_id: emailId, direction: 'credit', amount: 100000 + n, at: T + n * 1000, cp: `ACME CORP ${n}`, ref: `REF${n}`, fp: `fp${n}`, created_at: T + n, dup_of: null, reversal_of: null, ...over })
  return Number(r.lastInsertRowid)
}

/** Old-format source: 3 mails, 3 transactions (#2 duplicates #1, #3 reverses #1), plus every side table. */
function buildSource(dir: string): void {
  const s = openFintrayDb(join(dir, 'fintray.db'))
  const e1 = email(s, 1); const e2 = email(s, 2); const e3 = email(s, 3, { class: 'event' }); email(s, 4, { class: 'unknown', parse_status: 'failed' })
  const t1 = txn(s, e1, 1)
  const t2 = txn(s, e2, 2, { ref: null, dup_of: t1 })
  txn(s, e3, 3, { direction: 'debit', reversal_of: t1 })
  s.prepare("INSERT INTO txn_links(txn_id,email_id,role,note,created_at) VALUES(?,?,'confirmation',NULL,?)").run(t1, e3, T)
  s.prepare("INSERT INTO user_meta(txn_id,category,note,tags,hidden,not_dup,updated_at) VALUES(?,?,?,?,1,0,?)").run(t2, 'Sales', 'needle note', '["a"]', T)
  s.prepare('INSERT INTO ignored_subjects VALUES(?,?,?,?)').run('Weekly offers', 4, T, T)
  s.prepare('INSERT INTO alerts_shown VALUES(?,?)').run(t1, T)
  s.prepare("INSERT INTO review_state VALUES(?,'reviewed',?)").run(e3, T)
  for (const [k, v] of [['uidvalidity', '7'], ['last_uid', '4'], ['last_error', 'boom'], ['last_backup_at', '1']]) s.prepare('INSERT INTO sync_state VALUES(?,?)').run(k, v)
  s.close()
  writeFileSync(join(dir, 'config.json'), JSON.stringify(CONFIG))
  writeFileSync(join(dir, 'rules.json'), JSON.stringify(RULES))
}

const count = (d: FintrayDb, t: string): number => (d.prepare(`SELECT count(*) c FROM ${t}`).get() as { c: number }).c
const added = (rep: { tables: Array<{ table: string; added: number }> }, t: string): number => rep.tables.find((x) => x.table === t)!.added
const hashDir = (dir: string): string => createHash('sha256').update(readdirSync(dir).sort().map((f) => f + statSync(join(dir, f)).mtimeMs + readFileSync(join(dir, f)).toString('hex')).join('|')).digest('hex')

function make(over: Partial<FintrayImporterDeps> = {}): ReturnType<typeof createFintrayImporter> {
  return createFintrayImporter({
    db, backupDir: join(root, 'backups'), tmpRoot: root, rulesFile: join(root, 'fintray', 'rules.json'), now: () => T,
    settings: { exists: () => settingsExist, save: (s) => { saved = s } }, ...over
  })
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'ft318-'))
  srcDir = join(root, 'OldFinTray')
  mkdirSync(srcDir)
  buildSource(srcDir)
  db = openFintrayDb(':memory:')
  saved = null
  settingsExist = false
})
afterEach(() => { db.close(); rmSync(root, { recursive: true, force: true }) })

describe('preview', () => {
  it('returns counts, writes nothing, makes no backup, and never touches the source', async () => {
    const before = hashDir(srcDir)
    const rep = await make().preview(srcDir)
    expect(rep.sourceLabel).toBe('OldFinTray')
    expect(rep.tables.find((t) => t.table === 'raw_emails')).toEqual({ table: 'raw_emails', found: 4, added: 4, skipped: 0 })
    expect(added(rep, 'transactions')).toBe(3)
    expect(rep.after.transactions).toBe(3)
    expect(rep.before.transactions).toBe(0)
    expect(rep.cursor).toBe('copied')
    expect(rep.appPasswordNote).toBe(APP_PASSWORD_NOTE)
    for (const t of ['raw_emails', 'transactions', 'txn_links', 'user_meta', 'ignored_subjects', 'alerts_shown', 'review_state', 'sync_state']) expect(count(db, t)).toBe(0)
    expect(existsSync(join(root, 'backups'))).toBe(false)
    expect(saved).toBeNull()
    expect(hashDir(srcDir)).toBe(before)
  })
})

describe('run', () => {
  it('copies everything with remapped ids, one backup, settings without secrets and rules', async () => {
    // an unrelated live row so the old and new ids differ
    const live = email(db, 99)
    txn(db, live, 99)
    const before = hashDir(srcDir)
    const res = await make().run(srcDir)
    expect(added(res, 'raw_emails')).toBe(4)
    expect(added(res, 'transactions')).toBe(3)
    expect([added(res, 'txn_links'), added(res, 'user_meta'), added(res, 'ignored_subjects'), added(res, 'alerts_shown'), added(res, 'review_state')]).toEqual([1, 1, 1, 1, 1])
    expect(res.before.transactions).toBe(1)
    expect(res.after.transactions).toBe(4)
    expect(count(db, 'raw_emails')).toBe(5)
    // dup_of / reversal_of point at the NEW id of the first imported transaction
    const t1 = db.prepare("SELECT id FROM transactions WHERE ref_id='REF1'").get() as { id: number }
    expect(t1.id).not.toBe(1)
    expect((db.prepare("SELECT dup_of d FROM transactions WHERE counterparty='ACME CORP 2'").get() as { d: number }).d).toBe(t1.id)
    expect((db.prepare("SELECT reversal_of r FROM transactions WHERE counterparty='ACME CORP 3'").get() as { r: number }).r).toBe(t1.id)
    // the owner's edit is searchable (full-text index rebuilt) and the raw mail bytes survived
    expect(repo.listTxns(db, { q: 'needle', includeHidden: true, includeDup: true }).rows.map((r) => r.counterparty)).toEqual(['ACME CORP 2'])
    expect(Buffer.from((db.prepare("SELECT raw FROM raw_emails WHERE uid=1").get() as { raw: Uint8Array }).raw).toString()).toBe('raw1')
    // cursor continues; the error / backup keys are NOT copied
    expect(res.cursor).toBe('copied')
    expect(repo.getSync(db, 'last_uid')).toBe('4')
    expect(repo.getSync(db, 'last_error')).toBeNull()
    // the pre-import backup is a real, openable copy of the LIVE db taken before the write (it holds only the live row)
    expect(res.backupFile).toBeTruthy()
    const bk = openFintrayDb(res.backupFile!, { readOnly: true })
    expect(count(bk, 'transactions')).toBe(1)
    bk.close()
    // settings: mapped, no password, no app section; rules written
    expect(saved).not.toBeNull()
    expect(JSON.stringify(saved)).not.toMatch(/never-be-copied|nope|password/i)
    expect(saved!.mail.user).toBe('Owner@Example.com')
    expect(saved!.alerts.style).toBe('both')
    expect(saved!.accounts).toEqual([{ last4: '1234', nickname: 'Shop', includeInTotals: true }])
    expect((saved as unknown as Record<string, unknown>).app).toBeUndefined()
    expect(res.settings.applied).toBe(true)
    expect(loadRules(join(root, 'fintray', 'rules.json')).rules.aliases).toEqual([{ match: 'acme', name: 'ACME Ltd' }])
    expect(hashDir(srcDir)).toBe(before)
  })

  it('is idempotent: a second run adds nothing and makes no backup', async () => {
    const imp = make()
    await imp.run(srcDir)
    settingsExist = true
    const again = await imp.run(srcDir)
    expect(again.tables.every((t) => t.added === 0)).toBe(true)
    expect(again.tables.find((t) => t.table === 'raw_emails')!.skipped).toBe(4)
    expect(again.nothingToImport).toBe(true)
    expect(again.backupFile).toBeNull()
    expect(readdirSync(join(root, 'backups'))).toHaveLength(1)
    expect(count(db, 'transactions')).toBe(3)
    expect(again.after).toEqual(again.before)
  })

  it('keeps what Quot3 already has: a live edit, the cursor, settings and rules are never overwritten', async () => {
    const e = email(db, 1) // same sha256 as the old mail #1
    const t = txn(db, e, 1)
    repo.setMeta(db, t, { note: 'live note' }, T)
    repo.setSync(db, 'last_uid', '50')
    settingsExist = true
    writeFileSync(join(root, 'fintray-rules-existing'), '')
    const res = await make({ rulesFile: join(root, 'fintray-rules-existing') }).run(srcDir)
    expect(added(res, 'raw_emails')).toBe(3)
    expect(added(res, 'transactions')).toBe(2)
    expect(repo.getTxn(db, t)!.note).toBe('live note')
    expect(repo.getSync(db, 'last_uid')).toBe('50')
    expect(res.cursor).toBe('kept')
    expect(saved).toBeNull()
    expect(res.settings.applied).toBe(false)
    expect(res.rules.applied).toBe(false)
    expect(readFileSync(join(root, 'fintray-rules-existing'), 'utf8')).toBe('')
  })

  it('does not continue the cursor for a different Gmail address', async () => {
    const res = await make({ currentMailUser: () => 'someone.else@example.com' }).run(srcDir)
    expect(res.cursor).toBe('different-mailbox')
    expect(repo.getSync(db, 'last_uid')).toBeNull()
    expect(count(db, 'transactions')).toBe(3)
  })

  it('imports in batches of 500 and reports progress', async () => {
    const s = openFintrayDb(join(srcDir, 'fintray.db'))
    s.exec('BEGIN')
    for (let n = 100; n < 1200; n++) email(s, n)
    s.exec('COMMIT')
    s.close()
    const steps: number[] = []
    const res = await make({ onProgress: (p) => { if (p.table === 'raw_emails') steps.push(p.done) } }).run(srcDir)
    expect(added(res, 'raw_emails')).toBe(1104)
    expect(steps.filter((x, i) => i > 2 && x > 0).length).toBeGreaterThan(0)
    expect(new Set(steps.slice(0, 3))).toEqual(new Set([500, 1000, 1104]))
  })

  it('rolls back and writes nothing when the live database refuses a row; no backup is made', async () => {
    db.exec("CREATE TRIGGER boom BEFORE INSERT ON transactions BEGIN SELECT RAISE(ABORT,'boom'); END")
    await expect(make().run(srcDir)).rejects.toMatchObject({ code: 'ROLLED_BACK' })
    expect(count(db, 'raw_emails')).toBe(0)
    expect(existsSync(join(root, 'backups'))).toBe(false)
  })
})

describe('bad sources', () => {
  it('refuses a folder with no fintray.db and a file that is not a FinTray database', async () => {
    await expect(make().preview(join(root, 'nothing'))).rejects.toMatchObject({ code: 'NO_SOURCE' })
    const bad = join(root, 'bad')
    mkdirSync(bad)
    writeFileSync(join(bad, 'fintray.db'), 'this is not sqlite at all')
    const err = await make().preview(bad).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(FintrayImportError)
    expect((err as FintrayImportError).code).toBe('NOT_FINTRAY')
  })

  it('a corrupt config.json / rules.json is reported, not thrown, and the data still imports', async () => {
    writeFileSync(join(srcDir, 'config.json'), '{ nope')
    writeFileSync(join(srcDir, 'rules.json'), '[1')
    const res = await make().run(srcDir)
    expect(res.settings.errors[0]).toMatch(/not valid JSON/)
    expect(res.rules.errors[0]).toMatch(/not valid JSON/)
    expect(added(res, 'transactions')).toBe(3)
    expect(res.cursor).toBe('unconfirmed') // no config = Gmail address unknown = cursor not continued
  })
})

describe('mapOldConfig', () => {
  it('whitelists sections, falls back to defaults on bad values and never carries secrets', () => {
    const { settings, errors } = mapOldConfig({ mail: { user: 'not-an-email', port: 99999, senders: [], token: 'x' }, alerts: { style: 'loud', durationSec: 1 }, backfill: { sinceDate: 'yesterday' }, evil: { a: 1 } })
    expect(settings.mail.user).toBe('')
    expect(settings.mail.port).toBe(993)
    expect(settings.alerts.style).toBe('card')
    expect(settings.alerts.durationSec).toBe(6)
    expect(settings.backfill.sinceDate).toBe('2025-04-01')
    expect(errors.length).toBeGreaterThanOrEqual(5)
    expect(JSON.stringify(settings)).not.toMatch(/token|evil/)
  })
})
