// Legacy stub of src/main/fintray/vault (M28-F3): nothing is ever stored or read.
import type { FintrayVault } from '../../../../src/main/fintray/vault'

export type { VaultName, FintrayVault } from '../../../../src/main/fintray/vault'

export const VAULT_UNAVAILABLE = 'Windows could not protect the password on this PC, so it was not saved.'

export function createFintrayVault(_opts: { file: string; secrets: unknown }): FintrayVault {
  return {
    available: () => false,
    has: () => false,
    get: () => null,
    set: () => { throw new Error(VAULT_UNAVAILABLE) },
    clear: () => undefined
  }
}
