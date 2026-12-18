// Legacy stub of src/main/fintray/settingsStore (M28-F3): no file is read or written; the settings are the built-in defaults.
import type { FintrayConfigStore } from '../../../../src/main/fintray/settingsStore'
import { fintrayDefaults } from '../../../../src/shared/fintray/settings'
import { NOT_IN_EDITION } from '../notAvailable'

export type { FintrayConfigStore } from '../../../../src/main/fintray/settingsStore'

export function createFintrayConfigStore(_opts: { file: string; now?: () => number }): FintrayConfigStore {
  const cur = fintrayDefaults()
  return {
    get: () => cur,
    loadErrors: () => [],
    set: () => ({ settings: cur, errors: [NOT_IN_EDITION] }),
    exists: () => false,
    save: () => undefined,
    reload: () => undefined
  }
}
