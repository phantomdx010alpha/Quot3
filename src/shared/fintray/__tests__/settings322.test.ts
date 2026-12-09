import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { applyFintrayPatch, fintrayDefaults } from '../settings'
import { validateRules } from '../rules'
import { ROUTES, isRoutePath } from '../../routes'
import { ACTIONS, SHORTCUTS, allShortcuts, findShortcutConflicts, matchShortcut } from '../../shortcuts'
import {
  SHARING_WORDS, WIZARD_STEPS, accountName, alertsDraft, backupDraft, backupWords, buildAccountsPatch, buildAlertsPatch, buildBackupPatch, buildMailPatch, canAdvance,
  gapWords, importHeadline, importLines, mailDraft, nextStep, prevStep, readGaps, readImport, readInsights, readParties, readRules, rescanFrom, rescanFromAll, rulesToText,
  rupeesFromText, shouldAutoOpenWizard, textToRulesPatch, textToSenders, testWords
} from '../settingsModel'
import type { FintrayStatus } from '../channels'

const st = (o: Partial<FintrayStatus> = {}): FintrayStatus => ({ state: 'stopped', lastOkAt: null, lastError: null, retryInMs: null, paused: false, configured: false, newMails: 0, awayPending: 0, ...o })
const d = fintrayDefaults()

describe('Phase 322: settings drafts become patches the real settings accept', () => {
  it('defaults round-trip through every builder and apply with no errors', () => {
    const m = buildMailPatch(mailDraft(d)), a = buildAlertsPatch(alertsDraft(d)), b = buildBackupPatch(backupDraft(d)), c = buildAccountsPatch([])
    for (const x of [m, a, b, c]) expect(x.ok).toBe(true)
    let cur = d
    for (const x of [m, a, b, c]) { if (!x.ok) continue; const r = applyFintrayPatch(cur, x.patch); expect(r.errors).toEqual([]); cur = r.settings }
    expect(cur.alerts.durationSec).toBe(6)
    expect(cur.mail.senders).toEqual(['bankalerts@kotak.bank.in'])
  })
  it('mail: senders are split, lower-cased and de-duplicated; a bad address and no sender are named in plain words', () => {
    expect(textToSenders('A@B.com, a@b.com\n c@d.in ;')).toEqual(['a@b.com', 'c@d.in'])
    const bad = buildMailPatch({ ...mailDraft(d), user: 'nope', sendersText: '', port: '99999' })
    expect(bad.ok).toBe(false)
    if (!bad.ok) { expect(bad.errors.join(' ')).toMatch(/Gmail address/); expect(bad.errors.join(' ')).toMatch(/at least one sender/); expect(bad.errors.join(' ')).toMatch(/Port/) }
    expect(buildMailPatch({ ...mailDraft(d), user: 'me@gmail.com' }).ok).toBe(true)
  })
  it('alerts: rupees text, ranges and the daily time are checked before anything is sent', () => {
    expect(rupeesFromText('50,000')).toBe(50000)
    expect(rupeesFromText('12.5')).toBe(12.5)
    expect(rupeesFromText('')).toBe(0)
    expect(rupeesFromText('12abc')).toBeNull()
    const bad = buildAlertsPatch({ ...alertsDraft(d), minRupees: 'x', durationSec: '1', maxStack: '9', dailyTime: '25:00' })
    expect(bad.ok).toBe(false)
    if (!bad.ok) expect(bad.errors.length).toBe(4)
    const ok = buildAlertsPatch({ ...alertsDraft(d), highlightRupees: '1,00,000', dailyOn: true, dailyTime: '20:30' })
    expect(ok.ok && ok.patch.alerts.highlightRupees).toBe(100000)
  })
  it('accounts: digits only, each listed once, blank rows dropped, nickname trimmed', () => {
    const r = buildAccountsPatch([{ last4: 'xx12 34', nickname: ' Current ', includeInTotals: true }, { last4: '', nickname: '', includeInTotals: true }])
    expect(r.ok && r.patch.accounts).toEqual([{ last4: '1234', nickname: 'Current', includeInTotals: true }])
    expect(buildAccountsPatch([{ last4: '1234', nickname: '', includeInTotals: true }, { last4: '1234', nickname: 'b', includeInTotals: false }]).ok).toBe(false)
    expect(buildAccountsPatch([{ last4: '12', nickname: '', includeInTotals: true }]).ok).toBe(false)
    expect(accountName({ accounts: [{ last4: '1234', nickname: 'Current', includeInTotals: true }] }, '1234')).toBe('Current (1234)')
    expect(accountName(null, '9999')).toBe('Account 9999')
  })
  it('backup and start-up: whole-number limits and the scan-from date', () => {
    expect(buildBackupPatch({ ...backupDraft(d), sinceDate: '2025-13-40' }).ok).toBe(false)
    expect(buildBackupPatch({ ...backupDraft(d), keep: '0' }).ok).toBe(false)
    const ok = buildBackupPatch({ ...backupDraft(d), keep: '30', sinceDate: '2025-04-01', startWithQuot3: false })
    expect(ok.ok && ok.patch.app).toEqual({ startWithQuot3: false })
  })
})

describe('Phase 322: rules editor text', () => {
  it('round-trips the default rules through text and back to rules the validator accepts unchanged', () => {
    const rules = validateRules({}).rules
    const view = readRules({ rules, errors: [] }).rules
    const b = textToRulesPatch(rulesToText(view))
    expect(b.ok).toBe(true)
    if (!b.ok) return
    expect(validateRules({ ...rules, ...b.patch }).errors).toEqual([])
    expect(b.patch.categoryRules.length).toBe(rules.categoryRules.length)
    expect(b.patch.ignoreSubjects).toEqual(rules.ignoreSubjects)
  })
  it('every bad line is named by number and nothing is produced', () => {
    const b = textToRulesPatch({ ignore: 'ok\n([', categories: '', aliases: 'no arrow\nabc => ', categoryRules: 'nofield :: x :: Cat\ncounterparty :: a :: Cat :: sideways\ncounterparty :: ( :: Cat' })
    expect(b.ok).toBe(false)
    if (b.ok) return
    expect(b.errors.length).toBe(6)
    expect(b.errors.some((e) => e.startsWith('Ignore list, line 2'))).toBe(true)
    expect(b.errors.some((e) => e.startsWith('Category rules, line 3'))).toBe(true)
  })
  it('names and a direction survive', () => {
    const b = textToRulesPatch({ ignore: '', categories: 'Food\nFood', aliases: 'swiggy => Swiggy', categoryRules: 'narration :: rent :: Rent :: debit' })
    expect(b.ok && b.patch.categories).toEqual(['Food'])
    expect(b.ok && b.patch.categoryRules[0]).toEqual({ field: 'narration', match: 'rent', category: 'Rent', direction: 'debit' })
  })
})

describe('Phase 322: first-run wizard', () => {
  it('steps run welcome to done, back and next stay in range', () => {
    expect(WIZARD_STEPS[0]).toBe('welcome')
    expect(nextStep('done')).toBe('done')
    expect(prevStep('welcome')).toBe('welcome')
    expect(nextStep('mail')).toBe('password')
  })
  it('a step cannot be left until it is done; the import step is optional', () => {
    const none = { mailOk: false, hasPassword: false, testPassed: false, scanDateOk: false }
    expect(canAdvance('welcome', none)).toBe(true)
    expect(canAdvance('mail', none)).toBe(false)
    expect(canAdvance('password', { ...none, mailOk: true })).toBe(false)
    expect(canAdvance('test', { ...none, hasPassword: true })).toBe(false)
    expect(canAdvance('test', { ...none, testPassed: true })).toBe(true)
    expect(canAdvance('scan', none)).toBe(false)
    expect(canAdvance('import', none)).toBe(true)
  })
  it('opens by itself only for a FinTray with no address and no password, and never again once closed', () => {
    expect(shouldAutoOpenWizard(st(), d, false)).toBe(true)
    expect(shouldAutoOpenWizard(st(), d, true)).toBe(false)
    expect(shouldAutoOpenWizard(st({ configured: true }), d, false)).toBe(false)
    expect(shouldAutoOpenWizard(st(), { ...d, mail: { ...d.mail, user: 'a@b.com' } }, false)).toBe(false)
    expect(shouldAutoOpenWizard(null, d, false)).toBe(false)
  })
  it('test words never carry more than the plain message', () => {
    expect(testWords(null)).toBe('Not tested yet.')
    expect(testWords({ ok: true, message: '' })).toBe('The login works.')
    expect(testWords({ ok: false, step: 'login', message: 'Check the App Password.' })).toBe('Gmail did not accept the login. Check the App Password.')
  })
})

describe('Phase 322: import, insights and gaps readers (tolerant of any shape)', () => {
  const report = {
    sourceLabel: 'FinTray', tables: [{ table: 'transactions', found: 10, added: 8, skipped: 2 }, { table: 'user_meta', found: 3, added: 3, skipped: 0 }], before: { transactions: 5 }, after: { transactions: 13 },
    settings: { found: true, applied: true, errors: [] }, rules: { found: false, applied: false, errors: [] }, cursor: 'copied', appPasswordNote: 'The App Password could not be copied; enter it once.', nothingToImport: false, backupFile: 'x.db'
  }
  it('counts per table become plain lines and a headline for preview and done', () => {
    const v = readImport(report)
    expect(v).not.toBeNull()
    if (!v) return
    expect(importLines(v)).toEqual(['Transactions: 10 found, 8 new, 2 already here', 'Your notes, tags and categories: 3 found, 3 new, 0 already here'])
    expect(importHeadline(v, false)).toMatch(/11 new rows would be added/)
    expect(importHeadline(v, true)).toMatch(/Done\. 11 new rows/)
    expect(importHeadline({ ...v, nothingToImport: true }, false)).toMatch(/Nothing new/)
  })
  it('junk input gives null or empty views, never a throw', () => {
    expect(readImport(null)).toBeNull()
    expect(readImport({ tables: 'x' })).toBeNull()
    expect(readGaps(5)).toEqual({ total: 0, gaps: [] })
    expect(readInsights(undefined).months).toEqual([])
    expect(readParties({ parties: 'no' })).toEqual({ received: [], paid: [] })
    expect(readRules(null).rules.ignoreSubjects).toEqual([])
  })
  it('gaps: words use rupees from integer paise, and the rescan date is the IST day of the earlier balance', () => {
    const t = Date.UTC(2026, 10, 30, 20, 0) // 21:00 UTC = 01:30 IST on 1 Dec
    const g = readGaps({ total: 2, gaps: [{ account: '1234', fromAt: t, toAt: t + 3_600_000, gapPaise: 250000, expectedPaise: 1000000, actualPaise: 1250000 }, { account: '1234', fromAt: t - 86_400_000 * 3, toAt: t, gapPaise: -100, expectedPaise: 5, actualPaise: -95 }] })
    const w = gapWords(g.gaps[0]!, (a) => accountName({ accounts: [{ last4: '1234', nickname: 'Shop', includeInTotals: true }] }, a))
    expect(w.title).toContain('Shop (1234)')
    expect(w.title).toContain('came in')
    expect(w.title).toContain('\u20B92,500')
    expect(rescanFrom(g.gaps[0]!)).toBe('2026-12-01')
    expect(rescanFromAll(g.gaps)).toBe('2026-11-28')
    expect(rescanFromAll([])).toBeNull()
  })
  it('insights: months newest first, categories biggest first, parties split into received and paid', () => {
    const v = readInsights({ summary: { inPaise: 10, outPaise: 4, count: 3, byMonth: { '2026-10': { inPaise: 1, outPaise: 0, count: 1 }, '2026-12': { inPaise: 9, outPaise: 4, count: 2 } }, byCategory: { A: { inPaise: 1, outPaise: 1, count: 1 }, B: { inPaise: 9, outPaise: 9, count: 2 } } }, balances: [{ account: '1234', balancePaise: 500, at: 1 }, { account: '', balancePaise: 1, at: 1 }] })
    expect(v.months.map((m) => m.month)).toEqual(['2026-12', '2026-10'])
    expect(v.categories.map((c) => c.name)).toEqual(['B', 'A'])
    expect(v.balances.length).toBe(1)
    const p = readParties({ parties: [{ name: 'X', inPaise: 100, outPaise: 0, count: 1 }, { name: 'Y', inPaise: 0, outPaise: 700, count: 2 }, { name: 'Z', inPaise: 50, outPaise: 20, count: 1 }] })
    expect(p.received.map((x) => x.name)).toEqual(['X', 'Z'])
    expect(p.paid.map((x) => x.name)).toEqual(['Y', 'Z'])
  })
  it('backup words and the disabled sharing toggle say what is true', () => {
    expect(backupWords({ lastAt: null, dir: '', count: 0 }, 0)).toMatch(/No backup has been made yet/)
    expect(backupWords({ lastAt: 0, dir: '', count: 3 }, 3 * 3_600_000)).toBe('Last backup 3 h ago. 3 kept.')
    expect(SHARING_WORDS.signedOut).toMatch(/Sign in/)
  })
})

describe('Phase 322: routes, keys, palette, layering', () => {
  it('the three new pages are routes; each command has a palette entry and a key; no key conflicts', () => {
    for (const r of [ROUTES.fintrayInsights, ROUTES.fintraySettings, ROUTES.fintrayImport]) expect(isRoutePath(r)).toBe(true)
    for (const id of ['fintray.settings', 'fintray.insights', 'fintray.import']) {
      expect(ACTIONS.some((a) => a.id === id), id).toBe(true)
      expect(SHORTCUTS.some((s) => s.action === id), id).toBe(true)
    }
    expect(findShortcutConflicts(allShortcuts())).toEqual([])
    const k = (key: string) => ({ key, ctrlKey: false, shiftKey: false, altKey: true, metaKey: false })
    expect(matchShortcut(k('s'), ['fintray'])?.action).toBe('fintray.settings')
    expect(matchShortcut(k('i'), ['fintray'])?.action).toBe('fintray.insights')
    expect(matchShortcut(k('o'), ['fintray'])?.action).toBe('fintray.import')
    expect(matchShortcut(k('s'))).toBeNull()
  })
  it('the new screens reach FinTray only through the bridge: no electron / node / main imports, no storage APIs, no emoji, no hard-coded colours', () => {
    const base = resolve(__dirname, '../../../renderer')
    const files = [
      ...readdirSync(join(base, 'components/settings')).filter((f) => /^Fintray.*\.tsx$/.test(f)).map((f) => join(base, 'components/settings', f)),
      ...['SettingsPage', 'InsightsPage', 'ImportPage', 'Wizard'].map((f) => join(base, 'pages/fintray', f + '.tsx')),
      join(base, 'stores/fintraySettingsActions.ts')
    ]
    expect(files.length).toBeGreaterThan(9)
    for (const f of files) {
      const src = readFileSync(f, 'utf8')
      expect(src, f).not.toMatch(/from ['"](electron|node:[^'"]+|fs|path)['"]/)
      expect(src, f).not.toMatch(/src\/main|\.\.\/main\//)
      expect(src, f).not.toMatch(/localStorage|sessionStorage|indexedDB/)
      expect(src, f).not.toMatch(/dangerouslySetInnerHTML|eval\(|new Function/)
      expect(src, f).not.toMatch(/\p{Extended_Pictographic}/u)
      expect(src, f).not.toMatch(/#[0-9a-fA-F]{3,8}\b|\brgba?\(/)
    }
  })
})
