// Legacy stub of src/main/fintray/db/open (M28-F3). FinTray is not in this edition: the database is never opened.
// `openFintrayDb` throws; src/main/index.ts already wraps it in try / catch ("FinTray stays off and Quot3 itself is unaffected"), so
// `fintray` stays null, no service, tray, card window or channel is created. This is the ONE stub that throws, and only when called.
import type { FintrayDb as OrigDb, OpenFintrayDbOptions as OrigOpts } from '../../../../src/main/fintray/db/open'
import { NOT_IN_EDITION } from '../notAvailable'

export type FintrayDb = OrigDb
export type OpenFintrayDbOptions = OrigOpts

export class FintrayDbTooNewError extends Error {
  constructor(public readonly found: number, public readonly supported: number) {
    super(NOT_IN_EDITION)
    this.name = 'FintrayDbTooNewError'
  }
}

export function openFintrayDb(_file: string, _opts: OpenFintrayDbOptions = {}): FintrayDb {
  throw new Error(NOT_IN_EDITION)
}
