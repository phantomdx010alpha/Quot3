import type { PhoneDb } from '../data/db'
import { getSetting, setSecretRaw, resetSetting, SECRET_SETTING_PREFIX } from '../data/settingsRepo'
import type { KeystorePort } from '../native/keystore'

/** Phase 307 (M26) - where the sync vault's AES key lives. The vault (`session.ts`) only asks a provider for a key.
 *  browser = today's non-extractable `CryptoKey` kept in `settings` (unchanged). app = 32 random bytes kept in Android Keystore through the
 *  plugin and imported as a NON-EXTRACTABLE Web Crypto key on each start (the raw bytes are not kept in memory after the import). */
export const VAULT_KEY_SETTING = `${SECRET_SETTING_PREFIX}syncVaultKey`
export const KEYSTORE_KEY_NAME = 'quot3.syncVaultKey'

export type VaultKeyKind = 'browser' | 'app'

export class VaultKeyUnavailable extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'VaultKeyUnavailable'
  }
}

export interface VaultKeyProvider {
  readonly kind: VaultKeyKind
  /** The key, or null when none exists and `create` is false. Throws `VaultKeyUnavailable` when the key store cannot be used at all. */
  get(create: boolean): Promise<CryptoKey | null>
  /** Removes the stored key. */
  forget(): Promise<void>
}

export function browserKeyProvider(db: PhoneDb, subtle: SubtleCrypto | undefined): VaultKeyProvider {
  return {
    kind: 'browser',
    async get(create) {
      if (!subtle) throw new VaultKeyUnavailable('This browser cannot protect the login (no Web Crypto). Use https and a current Chrome.')
      const stored = await getSetting<CryptoKey | null>(db, VAULT_KEY_SETTING, null)
      if (stored) return stored
      if (!create) return null
      const k = await subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
      await setSecretRaw(db, VAULT_KEY_SETTING, k) // Phase 301: a CryptoKey is not JSON; this is the one named path
      return k
    },
    async forget() {
      await resetSetting(db, VAULT_KEY_SETTING)
    }
  }
}

const b64 = (u: Uint8Array): string => {
  let s = ''
  for (const c of u) s += String.fromCharCode(c)
  return btoa(s)
}
const unb64 = (s: string): Uint8Array<ArrayBuffer> | null => {
  try {
    const bin = atob(s)
    const out = new Uint8Array(new ArrayBuffer(bin.length))
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
    return out
  } catch {
    return null
  }
}

export function appKeyProvider(
  keystore: KeystorePort | (() => Promise<KeystorePort>),
  subtle: SubtleCrypto | undefined,
  random: (n: Uint8Array<ArrayBuffer>) => Uint8Array = (n) => globalThis.crypto.getRandomValues(n)
): VaultKeyProvider {
  let store: KeystorePort | null = typeof keystore === 'function' ? null : keystore
  let cached: CryptoKey | null = null
  const ks = async (): Promise<KeystorePort> => {
    if (store) return store
    try {
      store = await (keystore as () => Promise<KeystorePort>)()
      return store
    } catch {
      throw new VaultKeyUnavailable('This phone could not open its secure key store. Sign in again after restarting the app.')
    }
  }
  const imp = (raw: Uint8Array<ArrayBuffer>): Promise<CryptoKey> => subtle!.importKey('raw', raw, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt'])
  return {
    kind: 'app',
    async get(create) {
      if (!subtle) throw new VaultKeyUnavailable('This phone cannot protect the login (no Web Crypto).')
      if (cached) return cached
      const s = await ks()
      let text: string | null
      try {
        text = await s.get(KEYSTORE_KEY_NAME)
      } catch {
        throw new VaultKeyUnavailable('This phone could not read its secure key store.')
      }
      let raw = text ? unb64(text) : null
      if (raw && raw.length !== 32) raw = null // damaged value: treated as no key
      if (!raw) {
        if (!create) return null
        raw = new Uint8Array(new ArrayBuffer(32))
        random(raw)
        try {
          await s.set(KEYSTORE_KEY_NAME, b64(raw))
        } catch {
          throw new VaultKeyUnavailable('This phone could not save its secure key.')
        }
      }
      cached = await imp(raw)
      raw.fill(0)
      return cached
    },
    async forget() {
      cached = null
      try {
        await (await ks()).remove(KEYSTORE_KEY_NAME)
      } catch {
        // already gone or the store is unreachable: the encrypted blob is removed by the vault anyway
      }
    }
  }
}
