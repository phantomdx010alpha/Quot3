import { describe, expect, it } from 'vitest'
import { FEATURES } from '../edition'
import { ROUTES } from '../routes'
import { ACTIONS } from '../shortcuts'
import { isActionAvailable, isRouteAvailable, isSectionAvailable, isThemeAvailable } from '../editionGate'

const LEGACY = { fintray: false, ai: false, games: false, effectThemes: false } as const

describe('editionGate (Phase 332)', () => {
  it('the modern edition hides nothing', () => {
    expect(Object.values(FEATURES).every(Boolean)).toBe(true)
    for (const a of ACTIONS) expect(isActionAvailable(a.id)).toBe(true)
    for (const r of Object.values(ROUTES)) expect(isRouteAvailable(r)).toBe(true)
    for (const s of ['games', 'ai', 'themes', 'sync']) expect(isSectionAvailable(s)).toBe(true)
    expect(isThemeAvailable({ v2: { effects: {}, background: {} } })).toBe(true)
  })

  it('the legacy feature set hides FinTray, games, AI and effect themes, and nothing else', () => {
    expect(isRouteAvailable(ROUTES.games, LEGACY)).toBe(false)
    for (const r of [ROUTES.fintray, ROUTES.fintrayHistory, ROUTES.fintrayInsights, ROUTES.fintraySettings, ROUTES.fintrayImport]) expect(isRouteAvailable(r, LEGACY)).toBe(false)
    for (const r of [ROUTES.dashboard, ROUTES.create, ROUTES.history, ROUTES.customers, ROUTES.items, ROUTES.pricelist, ROUTES.settings]) expect(isRouteAvailable(r, LEGACY)).toBe(true)
    expect(isSectionAvailable('games', LEGACY)).toBe(false)
    expect(isSectionAvailable('ai', LEGACY)).toBe(false)
    for (const s of ['company', 'themes', 'shortcuts', 'dashboard', 'pricelist', 'backup', 'sync', 'seats', 'updates', 'about']) expect(isSectionAvailable(s, LEGACY)).toBe(true)
  })

  it('every FinTray / games / AI / effects action is hidden in legacy and every other action stays', () => {
    const hidden = ACTIONS.filter((a) => !isActionAvailable(a.id, LEGACY)).map((a) => a.id)
    expect(hidden).toContain('nav.games')
    expect(hidden).toContain('nav.fintray')
    expect(hidden).toContain('fintray.today')
    expect(hidden).toContain('ai.billingPanel.toggle')
    expect(hidden).toContain('settings.ai')
    expect(hidden).toContain('effects.toggle')
    for (const id of hidden) expect(/^(nav\.games|nav\.fintray|fintray\.|ai\.|games\.|settings\.(ai|games)|effects\.toggle)/.test(id)).toBe(true)
    expect(isActionAvailable('nav.create', LEGACY)).toBe(true)
    expect(isActionAvailable('nav.settings', LEGACY)).toBe(true)
  })

  it('a theme with effects or a background is dropped in legacy; plain themes stay', () => {
    expect(isThemeAvailable({ v2: { effects: { a: 1 } } }, LEGACY)).toBe(false)
    expect(isThemeAvailable({ v2: { background: { scene: 'waves' } } }, LEGACY)).toBe(false)
    expect(isThemeAvailable({ v2: {} }, LEGACY)).toBe(true)
    expect(isThemeAvailable({}, LEGACY)).toBe(true)
  })
})
