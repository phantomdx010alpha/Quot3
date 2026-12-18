// Legacy (Windows 7) replacement for src/shared/edition.ts. Same exports, legacy values.
// Swapped in by legacySwap (see swapMap.ts); never imported directly by src/.
export const IS_LEGACY: boolean = true

export interface EditionFeatures {
  readonly fintray: boolean
  readonly ai: boolean
  readonly games: boolean
  readonly effectThemes: boolean
}

export const FEATURES: Readonly<EditionFeatures> = { fintray: false, ai: false, games: false, effectThemes: false }
