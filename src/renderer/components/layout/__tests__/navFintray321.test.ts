import { describe, expect, it } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { ROUTES, initialNav, isRoutePath, navBack, navPush, currentPath } from '../../../../shared/routes'
import { ACTIONS, SHORTCUTS, allShortcuts, findShortcutConflicts, matchShortcut, primaryKeys } from '../../../../shared/shortcuts'
import { TOKEN_NAMES } from '../../../../shared/theme/tokens'
import { NAV_ITEMS, visibleNavItems } from '../navItems'

const FT_ACTIONS = ['fintray.today', 'fintray.history', 'fintray.search', 'fintray.checkNow', 'fintray.pause', 'fintray.export', 'fintray.prevDay', 'fintray.nextDay', 'fintray.testAlert'] as const
const key = (k: string, o: Partial<{ ctrlKey: boolean; shiftKey: boolean; altKey: boolean; metaKey: boolean }> = {}) => ({ key: k, ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, ...o })

describe('Phase 321: FinTray route, side rail, shortcuts, palette', () => {
  it('both FinTray routes are real routes and Esc returns to the Dashboard', () => {
    expect(isRoutePath('/fintray')).toBe(true)
    expect(isRoutePath('/fintray/history')).toBe(true)
    const s = navPush(initialNav(), ROUTES.fintrayHistory)
    expect(currentPath(s)).toBe('/fintray/history')
    expect(currentPath(navBack(s))).toBe(ROUTES.dashboard)
  })
  it('the side rail has a FinTray entry with its own key, shown even with Games off', () => {
    const item = NAV_ITEMS.find((i) => i.path === ROUTES.fintray)
    expect(item?.action).toBe('nav.fintray')
    expect(visibleNavItems(NAV_ITEMS, false).some((i) => i.path === ROUTES.fintray)).toBe(true)
    expect(primaryKeys('nav.fintray')).toBe('Alt+F')
    expect(matchShortcut(key('f', { altKey: true }))?.action).toBe('nav.fintray')
  })
  it('every FinTray command has a palette entry AND a key (rule 4.7), and no key conflicts', () => {
    for (const id of ['nav.fintray', ...FT_ACTIONS]) {
      expect(ACTIONS.some((a) => a.id === id), id).toBe(true)
      expect(SHORTCUTS.some((s) => s.action === id), id).toBe(true)
    }
    expect(findShortcutConflicts(allShortcuts())).toEqual([])
  })
  it('page keys work only in the fintray scope: / opens search, Left / Right step days', () => {
    expect(matchShortcut(key('/'))).toBeNull()
    expect(matchShortcut(key('/'), ['fintray'])?.action).toBe('fintray.search')
    expect(matchShortcut(key('ArrowLeft'), ['fintray'])?.action).toBe('fintray.prevDay')
    expect(matchShortcut(key('ArrowRight'), ['fintray'])?.action).toBe('fintray.nextDay')
    expect(matchShortcut(key('ArrowLeft'), ['history'])).toBeNull()
  })
  it('the FinTray tokens are whitelisted, defined in the bare :root block, and use no hard-coded colour', () => {
    const css = readFileSync(resolve(__dirname, '../../../styles/tokens.css'), 'utf8')
    const rootBlock = /:root\s*\{([^{}]*)\}/.exec(css)?.[1] ?? ''
    for (const n of ['--fintray-credit', '--fintray-debit', '--fintray-banner-bg', '--fintray-row-hover', '--fintray-row-height']) {
      expect(TOKEN_NAMES).toContain(n)
      expect(rootBlock).toContain(n + ':')
    }
    const ft = readFileSync(resolve(__dirname, '../../../styles/fintray.css'), 'utf8')
    expect(ft).not.toMatch(/#[0-9a-fA-F]{3,8}\b/)
    expect(ft).not.toMatch(/\brgba?\(|\bhsla?\(/)
  })
})

describe('Phase 321: FinTray pages keep the layering rules', () => {
  const dir = resolve(__dirname, '../../../pages/fintray')
  const files = readdirSync(dir).filter((f) => /\.tsx?$/.test(f))
  it('the pages only reach FinTray through the bridge: no main / electron / sqlite / imap imports, no emoji, no storage APIs', () => {
    expect(files.length).toBeGreaterThan(5)
    for (const f of files) {
      const src = readFileSync(join(dir, f), 'utf8')
      expect(src, f).not.toMatch(/from ['"][^'"]*(\/main\/|electron|better-sqlite3|imapflow|mailparser)/)
      expect(src, f).not.toMatch(/localStorage|sessionStorage|dangerouslySetInnerHTML|innerHTML/)
      expect(src, f).not.toMatch(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u)
    }
  })
  it('nothing in the pages can delete a transaction', () => {
    for (const f of files) expect(readFileSync(join(dir, f), 'utf8'), f).not.toMatch(/txnDelete|deleteTxn|DELETE FROM/i)
  })
})
