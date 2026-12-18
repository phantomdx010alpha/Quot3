// Legacy stub of src/main/games/gameCatalog (M28-F3): an empty catalogue; no file is read.
import type { GameCatalog, CatalogResult } from '../../../../src/main/games/gameCatalog'

export type { GameCredit, CatalogResult, GameCatalog } from '../../../../src/main/games/gameCatalog'

export function createGameCatalog(_deps: { gamesRoot: string; warn?: (msg: string, extra?: unknown) => void }): GameCatalog {
  const empty = (): CatalogResult => ({ games: [], skipped: 0, problems: [] })
  return { list: empty, reload: empty, get: () => null, credits: () => [], license: () => null }
}
