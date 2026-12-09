// Phase 320 (M27-0 rules): the App Password (and later the FCM key) live ONLY encrypted by the OS (Electron safeStorage / Windows DPAPI,
// through the existing `SecretStore`). The file holds an opaque blob; the password is never returned to the renderer, never logged,
// never written in plain text. If the OS cannot protect it, nothing is stored and the owner is told in plain words.
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type { SecretStore } from '../sync/secretStore'

export type VaultName = 'appPassword' | 'fcmKey'
export const VAULT_UNAVAILABLE = 'Windows could not protect the password on this PC, so it was not saved.'

export interface FintrayVault {
  available(): boolean
  has(name?: VaultName): boolean
  get(name?: VaultName): string | null
  /** Throws `Error(VAULT_UNAVAILABLE)` when the OS cannot encrypt. */
  set(value: string, name?: VaultName): void
  clear(name?: VaultName): void
}

export function createFintrayVault(opts: { file: string; secrets: SecretStore }): FintrayVault {
  const read = (): Record<string, string> => {
    try {
      if (!existsSync(opts.file)) return {}
      const o = JSON.parse(readFileSync(opts.file, 'utf8')) as unknown
      if (!o || typeof o !== 'object' || Array.isArray(o)) return {}
      const out: Record<string, string> = {}
      for (const [k, v] of Object.entries(o as Record<string, unknown>)) if (typeof v === 'string') out[k] = v
      return out
    } catch { return {} }
  }
  const write = (m: Record<string, string>): void => {
    mkdirSync(dirname(opts.file), { recursive: true })
    if (Object.keys(m).length === 0) { rmSync(opts.file, { force: true }); return }
    const tmp = `${opts.file}.tmp`
    writeFileSync(tmp, JSON.stringify(m), 'utf8')
    renameSync(tmp, opts.file)
  }
  return {
    available: () => opts.secrets.available(),
    has: (name = 'appPassword') => typeof read()[name] === 'string',
    get(name = 'appPassword') {
      const blob = read()[name]
      if (!blob) return null
      try { return opts.secrets.decrypt(blob) } catch { return null }
    },
    set(value, name = 'appPassword') {
      if (!opts.secrets.available()) throw new Error(VAULT_UNAVAILABLE)
      const m = read()
      m[name] = opts.secrets.encrypt(value)
      write(m)
    },
    clear(name = 'appPassword') {
      const m = read()
      delete m[name]
      write(m)
    }
  }
}
