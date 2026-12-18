// Legacy stub of src/main/ipc/games (M28-F3): the same `games:*` channel names, each answering "not available in this edition".
import { offHandlers } from '../notAvailable'

export type { GamesPorts } from '../../../../src/main/ipc/games'

export const GAMES_CHANNELS = ['games:list', 'games:getState', 'games:setState', 'games:pickRandom', 'games:getCredits', 'games:getLicense'] as const

export function gamesHandlers(_p: unknown): Record<string, (raw: unknown) => Promise<unknown>> {
  return offHandlers(GAMES_CHANNELS)
}
