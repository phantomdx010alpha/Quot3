// Milestone 28 (Phase 330): the ONE edition switch. Pure: no electron / node / DOM imports.
// The modern edition (Electron 44, Windows 10/11) is this file as written. The Windows 7 "legacy" build swaps this
// whole module for `legacy/shims/edition.ts` (IS_LEGACY = true, every feature false) through the legacySwap build plugin.
// Consumers read `FEATURES.x` only; nothing reads the OS or an environment variable to decide the edition.

export const IS_LEGACY: boolean = false

export interface EditionFeatures {
  readonly fintray: boolean
  readonly ai: boolean
  readonly games: boolean
  readonly effectThemes: boolean
}

export const FEATURES: Readonly<EditionFeatures> = { fintray: true, ai: true, games: true, effectThemes: true }
