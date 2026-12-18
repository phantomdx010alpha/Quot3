// Milestone 28 (Phase 332): which parts of the UI an edition shows. Pure: no electron / node / DOM imports.
// Reads `FEATURES` from the edition module (swapped by the legacy build). With every feature true (the modern edition) every function here
// answers "available" and changes nothing. Each helper also takes the feature set as an argument so a test can prove the legacy answers.
import { FEATURES, type EditionFeatures } from './edition'
import { ROUTES } from './routes'

type Features = Readonly<EditionFeatures>
type FeatureKey = keyof EditionFeatures

const FINTRAY_ROUTES: readonly string[] = [ROUTES.fintray, ROUTES.fintrayHistory, ROUTES.fintrayInsights, ROUTES.fintraySettings, ROUTES.fintrayImport]

/** The feature a route belongs to, or null for a route every edition has. */
export function routeFeature(path: string): FeatureKey | null {
  if (path === ROUTES.games) return 'games'
  if (FINTRAY_ROUTES.includes(path)) return 'fintray'
  return null
}

/** The feature a shortcut / palette action belongs to, or null. */
export function actionFeature(id: string): FeatureKey | null {
  if (id === 'nav.games' || id.startsWith('games.') || id === 'settings.games') return 'games'
  if (id === 'nav.fintray' || id.startsWith('fintray.')) return 'fintray'
  if (id.startsWith('ai.') || id === 'settings.ai') return 'ai'
  if (id === 'effects.toggle') return 'effectThemes'
  return null
}

/** The feature a Settings section belongs to, or null. */
export function sectionFeature(id: string): FeatureKey | null {
  if (id === 'games') return 'games'
  if (id === 'ai') return 'ai'
  return null
}

export const isRouteAvailable = (path: string, f: Features = FEATURES): boolean => { const k = routeFeature(path); return k === null || f[k] }
export const isActionAvailable = (id: string, f: Features = FEATURES): boolean => { const k = actionFeature(id); return k === null || f[k] }
export const isSectionAvailable = (id: string, f: Features = FEATURES): boolean => { const k = sectionFeature(id); return k === null || f[k] }

/** A theme that needs effects or a 3D / shader background is an "effect theme". */
export function isEffectTheme(t: { v2?: { effects?: unknown; background?: unknown } | undefined }): boolean {
  return Boolean(t.v2 && (t.v2.effects !== undefined || t.v2.background !== undefined))
}
export const isThemeAvailable = (t: { v2?: { effects?: unknown; background?: unknown } | undefined }, f: Features = FEATURES): boolean => f.effectThemes || !isEffectTheme(t)
