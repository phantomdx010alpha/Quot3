// Phase 320: pure parts of the FinTray main wiring (settings schema, IPC schemas, tray model, schedule rules, card slots).
import { describe, expect, it } from 'vitest'
import { applyFintrayPatch, dropSecretKeys, engineSlice, fintrayDefaults, readFintraySettings } from '../settings'
import { FINTRAY_CHANNELS, FINTRAY_EVENTS, FINTRAY_LATER } from '../channels'
import { FINTRAY_SCHEMAS, txnFilterSchema } from '../ipc'
import { fintrayBackgroundForce, fintrayBackgroundNotice, fintrayTrayModel } from '../trayModel'
import { backupDue, cardSlot, CARD_H, CARD_W, summaryDue } from '../schedule'
import { EVENT_CHANNELS } from '../../ipc'

describe('settings schema (M27-4)', () => {
  it('defaults are valid and nothing is secret', () => {
    const d = fintrayDefaults()
    expect(applyFintrayPatch(d, {}).errors).toEqual([])
    expect(JSON.stringify(d)).not.toMatch(/"(password|secret|token|apiKey)"/i)
    expect(d.alerts.away).toEqual({ enabled: true, minCount: 1 })
    expect(d.sync.share).toBe(false)
  })
  it('applies a patch section by section; a bad section is reported and not saved', () => {
    const r = applyFintrayPatch(fintrayDefaults(), { alerts: { durationSec: 500 }, backup: { keep: 30 }, mail: { user: 'me@example.com' } })
    expect(r.settings.backup.keep).toBe(30)
    expect(r.settings.mail.user).toBe('me@example.com')
    expect(r.settings.alerts.durationSec).toBe(6)
    expect(r.errors.join(' ')).toMatch(/alerts\.durationSec/)
  })
  it('refuses unknown keys and a bad e-mail; keeps the old value', () => {
    expect(applyFintrayPatch(fintrayDefaults(), { nope: 1 }).errors.length).toBeGreaterThan(0)
    const r = applyFintrayPatch(fintrayDefaults(), { mail: { user: 'not an email' } })
    expect(r.settings.mail.user).toBe('')
    expect(r.errors.length).toBe(1)
  })
  it('lower-cases and de-duplicates senders; needs at least one', () => {
    const r = applyFintrayPatch(fintrayDefaults(), { mail: { senders: ['A@B.com', 'a@b.com', ' c@d.com '] } })
    expect(r.settings.mail.senders).toEqual(['a@b.com', 'c@d.com'])
    expect(applyFintrayPatch(fintrayDefaults(), { mail: { senders: [] } }).errors.length).toBe(1)
  })
  it('accounts: last 4 digits only, each once', () => {
    const ok = applyFintrayPatch(fintrayDefaults(), { accounts: [{ last4: 'xx1234', nickname: ' Main ' }] })
    expect(ok.settings.accounts).toEqual([{ last4: '1234', nickname: 'Main', includeInTotals: true }])
    expect(applyFintrayPatch(fintrayDefaults(), { accounts: [{ last4: '1234' }, { last4: '1234' }] }).errors.length).toBe(1)
  })
  it('secret-looking keys are dropped everywhere (requireAuthPass is kept)', () => {
    const o = dropSecretKeys({ mail: { appPassword: 'x', requireAuthPass: true, host: 'h' }, apiKey: 'k', fcmToken: 't', keep: 3 }) as Record<string, unknown>
    expect(JSON.stringify(o)).not.toMatch(/appPassword|apiKey|fcmToken/)
    expect((o.mail as Record<string, unknown>).requireAuthPass).toBe(true)
    expect(o.keep).toBe(3)
    // a patch that smuggles a password is refused as unknown or dropped, never stored
    const r = applyFintrayPatch(fintrayDefaults(), { mail: { password: 'secret1' } })
    expect(JSON.stringify(r.settings)).not.toContain('secret1')
  })
  it('reads a stored file tolerantly: bad section falls back, unknown keys are returned for the store to keep', () => {
    const r = readFintraySettings({ version: 1, mail: { user: 'me@example.com', port: 'x' }, backup: { keep: 5 }, futureThing: { a: 1 }, push: { enabled: true, token: 'zzz' } })
    expect(r.settings.backup.keep).toBe(5)
    expect(r.settings.mail.port).toBe(993)
    expect(r.errors.some((e) => e.startsWith('mail'))).toBe(true)
    expect(r.extra).toEqual({ futureThing: { a: 1 } })
    expect(JSON.stringify(r.settings)).not.toContain('zzz')
    expect(readFintraySettings('garbage').settings).toEqual(fintrayDefaults())
  })
  it('engine slice has what the mail engine reads', () => {
    const e = engineSlice(fintrayDefaults())
    expect(Object.keys(e).sort()).toEqual(['accounts', 'alerts', 'backfill', 'mail'])
  })
})

describe('IPC contract (M27-3)', () => {
  it('every channel has a schema and the lists agree', () => {
    expect(Object.keys(FINTRAY_SCHEMAS).sort()).toEqual([...FINTRAY_CHANNELS].sort())
    expect(new Set(FINTRAY_CHANNELS).size).toBe(FINTRAY_CHANNELS.length)
    for (const c of FINTRAY_CHANNELS) expect(c.startsWith('fintray:')).toBe(true)
    for (const c of FINTRAY_LATER) expect(FINTRAY_CHANNELS).toContain(c)
  })
  it('events are in the renderer allow-list', () => {
    for (const e of FINTRAY_EVENTS) expect(EVENT_CHANNELS).toContain(e)
  })
  it('payloads are strict: unknown keys, bad ranges and wrong types are refused', () => {
    expect(FINTRAY_SCHEMAS['fintray:settings:get'].safeParse({ extra: 1 }).success).toBe(false)
    expect(FINTRAY_SCHEMAS['fintray:txn:get'].safeParse({ id: 0 }).success).toBe(false)
    expect(FINTRAY_SCHEMAS['fintray:txn:get'].safeParse({ id: 3 }).success).toBe(true)
    expect(txnFilterSchema.safeParse({ limit: 201 }).success).toBe(false)
    expect(txnFilterSchema.safeParse({ limit: 200, offset: 0, q: 'x' }).success).toBe(true)
    expect(FINTRAY_SCHEMAS['fintray:secret:set'].safeParse({ password: '' }).success).toBe(false)
    expect(FINTRAY_SCHEMAS['fintray:secret:set'].safeParse({ password: 'x'.repeat(65) }).success).toBe(false)
    expect(FINTRAY_SCHEMAS['fintray:backfill:run'].safeParse({ since: '2025-4-1' }).success).toBe(false)
    expect(FINTRAY_SCHEMAS['fintray:backfill:run'].safeParse({ since: '2025-04-01' }).success).toBe(true)
    expect(FINTRAY_SCHEMAS['fintray:txn:setMeta'].safeParse({ id: 1, tags: new Array(11).fill('a') }).success).toBe(false)
    expect(FINTRAY_SCHEMAS['fintray:txn:setMeta'].safeParse({ id: 1, note: 'x'.repeat(501) }).success).toBe(false)
  })
  it('no channel returns or accepts a way to READ the password', () => {
    expect(FINTRAY_CHANNELS.filter((c) => /secret/.test(c)).sort()).toEqual(['fintray:secret:clear', 'fintray:secret:has', 'fintray:secret:set'])
  })
})

describe('tray model, background rule, schedule, card slots', () => {
  const base = { state: 'idling' as const, paused: false, configured: true, awayPending: 0 }
  it('second tray menu', () => {
    expect(fintrayTrayModel(base).items.map((i) => i.id)).toEqual(['open', 'checkNow', 'pause'])
    expect(fintrayTrayModel({ ...base, paused: true }).items.find((i) => i.id === 'pause')?.label).toBe('Resume alerts')
    expect(fintrayTrayModel({ ...base, awayPending: 2 }).items.map((i) => i.id)).toContain('away')
    expect(fintrayTrayModel({ ...base, configured: false }).items.map((i) => i.id)).toEqual(['open'])
    expect(fintrayTrayModel({ ...base, state: 'auth_failed' }).tooltip).toMatch(/sign-in/)
    expect(fintrayTrayModel({ ...base, paused: true }).tooltip).toMatch(/paused/)
  })
  it('FinTray on forces background mode on, never off; says so in plain words', () => {
    expect(fintrayBackgroundForce({ configured: true, startWithQuot3: true })).toEqual({ keepRunning: true, startWithWindows: true })
    expect(fintrayBackgroundForce({ configured: true, startWithQuot3: false })).toEqual({ keepRunning: true, startWithWindows: false })
    expect(fintrayBackgroundForce({ configured: false, startWithQuot3: true })).toEqual({ keepRunning: false, startWithWindows: false })
    expect(fintrayBackgroundNotice({ configured: false, startWithQuot3: true, storedKeepRunning: false })).toBe('')
    expect(fintrayBackgroundNotice({ configured: true, startWithQuot3: true, storedKeepRunning: false })).toMatch(/keeps running in the background.*starts with Windows/)
  })
  it('backup and daily-summary due rules (IST)', () => {
    const H = 3600000
    expect(backupDue({ enabled: true, everyHours: 24 }, 0, 25 * H)).toBe(true)
    expect(backupDue({ enabled: true, everyHours: 24 }, 2 * H, 25 * H)).toBe(false)
    expect(backupDue({ enabled: false, everyHours: 24 }, 0, 99 * H)).toBe(false)
    const at = (istHm: string): number => Date.parse(`2026-12-08T${istHm}:00Z`) - 330 * 60000
    expect(summaryDue({ enabled: true, time: '21:00' }, at('20:59'), null)).toBe(false)
    expect(summaryDue({ enabled: true, time: '21:00' }, at('21:00'), null)).toBe(true)
    expect(summaryDue({ enabled: true, time: '21:00' }, at('21:30'), '2026-12-08')).toBe(false)
    expect(summaryDue({ enabled: true, time: '21:00' }, at('21:30'), '2026-12-07')).toBe(true)
    expect(summaryDue({ enabled: false, time: '21:00' }, at('22:00'), null)).toBe(false)
    expect(summaryDue({ enabled: true, time: '9pm' }, at('22:00'), null)).toBe(false)
  })
  it('card slots stack away from the chosen corner', () => {
    const area = { x: 0, y: 0, width: 1920, height: 1040 }
    const br0 = cardSlot(area, 'bottom-right', 0), br1 = cardSlot(area, 'bottom-right', 1)
    expect(br0.x + CARD_W).toBeLessThanOrEqual(1920)
    expect(br0.y + CARD_H).toBeLessThanOrEqual(1040)
    expect(br1.y).toBeLessThan(br0.y)
    expect(cardSlot(area, 'top-left', 0).x).toBeLessThan(40)
    expect(cardSlot(area, 'top-left', 1).y).toBeGreaterThan(cardSlot(area, 'top-left', 0).y)
  })
})
